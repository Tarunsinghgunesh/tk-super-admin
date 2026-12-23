"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Gift,
  IndianRupee,
  Loader2,
  Percent,
  Phone,
  Plus,
  Power,
  Printer,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { ClientCommunicationActions } from "@/components/ClientCommunicationActions";
import { ComboPlanRows, EditablePlanRow } from "@/components/ComboPlanRows";
import { PaymentInputPayload, RecordPaymentModal } from "@/components/RecordPaymentModal";
import { TapServeQrModal } from "@/components/TapServeQrModal";
import { useVault } from "@/components/VaultProvider";
import { exportBrandedPdfReport, exportExcelWorkbook } from "@/lib/exportUtils";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import {
  computeAdvanceAmount,
  syncPaymentToCashbook,
  tapservePropertyToInvoice,
} from "@/lib/messaging";
import { parseApiResponse } from "@/lib/safeFetch";
import { SERVICE_CATALOG, TAPSERVE_CATALOG_TERMS } from "@/lib/serviceCatalog";
import { Property } from "@/types/vault";

const formatINR = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

export default function TapServePage() {
  const { data, session, permissions, loading, refreshData, notify } = useVault();
  const tapserveCatalog = SERVICE_CATALOG.filter((s) => s.vertical === "tapserve");
  const [copiedPkgId, setCopiedPkgId] = useState<string | null>(null);

  function copyTapServeQuote(pkg: (typeof tapserveCatalog)[number]) {
    const text = `TK Web Solutions — ${pkg.plan_name}\nSetup Investment: ₹${pkg.default_unit_price.toLocaleString("en-IN")}\nIncludes: ${pkg.description}\n\n• 50% advance to confirm venue setup\n• Live Demo: https://the-katha-cafe-3d.vercel.app/`;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedPkgId(pkg.id);
      notify("TapServe Quote Copied", `${pkg.plan_name} ready to paste.`);
      setTimeout(() => setCopiedPkgId(null), 1800);
    });
  }

  function shareAllTapServeWhatsapp() {
    const lines = [
      "*TK Web Solutions — TapServe Hospitality Packages*",
      "",
      ...tapserveCatalog.map(
        (p) => `• *${p.plan_name}* — ₹${p.default_unit_price.toLocaleString("en-IN")} (${p.description})`
      ),
      "",
      `*Terms:* ${TAPSERVE_CATALOG_TERMS.slice(0, 2).join(" | ")}`,
    ];
    window.open(
      `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  const [chartsReady, setChartsReady] = useState(false);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [onboardSaving, setOnboardSaving] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [qrModalProperty, setQrModalProperty] = useState<Property | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<Property | null>(null);
  const [paymentModalTab, setPaymentModalTab] = useState<"record" | "advance_request">("record");
  const [paymentModalPreset, setPaymentModalPreset] = useState<"advance50" | "full">("full");
  const [suspendTarget, setSuspendTarget] = useState<Property | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusCheckResult, setStatusCheckResult] = useState<string | null>(null);

  const [globalRate, setGlobalRate] = useState<string>("");
  const [applyToExisting, setApplyToExisting] = useState(false);
  const [rateEdits, setRateEdits] = useState<Record<string, string>>({});

  // QR Analytics filters
  const [scanPropFilter, setScanPropFilter] = useState<string>("all");
  const [scanRange, setScanRange] = useState<"today" | "7d" | "30d">("7d");
  const [testScanType, setTestScanType] = useState<"room" | "table">("room");
  const [testScanCode, setTestScanCode] = useState("101");

  const [onboardForm, setOnboardForm] = useState({
    name: "",
    city: "Bharatpur",
    commission_rate: "3.00",
    status: "active" as "active" | "trial",
    upi_id: "",
    contact_phone: "",
    contact_email: "",
    base_url: "https://tapserve.tkwebsolutions.in",
    room_range: "101-110",
    table_range: "T01-T06",
  });
  const [onboardPlans, setOnboardPlans] = useState<EditablePlanRow[]>([
    {
      plan_name: "TapServe Hotel / Resort Plan",
      description: "Room & Table Ordering + Concierge Requests + Running Folio & KDS",
      qty: 1,
      unit_price: 7500,
    },
  ]);

  const [orderForm, setOrderForm] = useState({
    property_id: "",
    order_ref: "",
    base_total: "",
    display_mrp_total: "",
    guest_phone: "",
    payment_mode: "upi" as "upi" | "cash",
  });

  const [ledgerFilter, setLedgerFilter] = useState<"all" | "unpaid" | "settled">("all");
  const [loyaltySearch, setLoyaltySearch] = useState("");
  const [loyaltyPropFilter, setLoyaltyPropFilter] = useState("all");
  const [claimingGuestKey, setClaimingGuestKey] = useState<string | null>(null);

  useEffect(() => {
    setChartsReady(true);
  }, []);

  const ledgerSummary = useMemo(() => {
    if (!data) return { upiUnpaid: 0, cashUnpaid: 0, totalUnpaid: 0, totalSettled: 0 };
    const unpaid = data.tapserve_ledger.filter((l) => l.status === "unpaid");
    const settled = data.tapserve_ledger.filter((l) => l.status === "settled");
    return {
      upiUnpaid: unpaid
        .filter((l) => l.payment_mode === "upi")
        .reduce((s, l) => s + Number(l.commission_amount), 0),
      cashUnpaid: unpaid
        .filter((l) => l.payment_mode === "cash")
        .reduce((s, l) => s + Number(l.commission_amount), 0),
      totalUnpaid: unpaid.reduce((s, l) => s + Number(l.commission_amount), 0),
      totalSettled: settled.reduce((s, l) => s + Number(l.commission_amount), 0),
    };
  }, [data]);

  const guestLoyaltyList = useMemo(() => {
    if (!data) return [];
    const target = Math.max(1, Number(data.settings.loyalty_target_points ?? 5));
    const map = new Map<
      string,
      {
        key: string;
        propertyId: string;
        propertyName: string;
        guestPhone: string;
        totalPoints: number;
        claimedRewards: number;
        ordersCount: number;
        totalSpent: number;
        lastOrderAt: string;
      }
    >();

    data.tapserve_ledger.forEach((l) => {
      if (!l.guest_phone) return;
      if (loyaltyPropFilter !== "all" && l.property_id !== loyaltyPropFilter) return;
      const digits = l.guest_phone.replace(/\D/g, "");
      const phoneKey = digits.length > 10 ? digits.slice(-10) : digits;
      if (!phoneKey) return;
      const key = `${l.property_id}::${phoneKey}`;
      const propName =
        data.properties.find((p) => p.id === l.property_id)?.name || "TapServe Property";
      const existing = map.get(key);
      if (existing) {
        existing.totalPoints += Number(l.loyalty_point_awarded ?? 0);
        existing.claimedRewards += l.loyalty_reward_claimed ? 1 : 0;
        existing.ordersCount += 1;
        existing.totalSpent += Number(l.base_price_total ?? l.base_total ?? 0);
        if (l.created_at > existing.lastOrderAt) existing.lastOrderAt = l.created_at;
      } else {
        map.set(key, {
          key,
          propertyId: l.property_id,
          propertyName: propName,
          guestPhone: l.guest_phone,
          totalPoints: Number(l.loyalty_point_awarded ?? 0),
          claimedRewards: l.loyalty_reward_claimed ? 1 : 0,
          ordersCount: 1,
          totalSpent: Number(l.base_price_total ?? l.base_total ?? 0),
          lastOrderAt: l.created_at,
        });
      }
    });

    const q = loyaltySearch.trim().toLowerCase();
    return Array.from(map.values())
      .map((item) => {
        const unlockedRewards = Math.floor(item.totalPoints / target);
        const availableToClaim = Math.max(0, unlockedRewards - item.claimedRewards);
        const remainingPts = Math.max(0, item.totalPoints - item.claimedRewards * target);
        const cyclePoints = availableToClaim > 0 ? target : remainingPts % target;
        return {
          ...item,
          target,
          unlockedRewards,
          availableToClaim,
          cyclePoints,
        };
      })
      .filter((row) =>
        q
          ? row.guestPhone.toLowerCase().includes(q) ||
            row.propertyName.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => b.availableToClaim - a.availableToClaim || b.totalPoints - a.totalPoints);
  }, [data, loyaltyPropFilter, loyaltySearch]);

  const qrAnalytics = useMemo(() => {
    if (!data) return null;
    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const cutoffDays = scanRange === "today" ? 1 : scanRange === "7d" ? 7 : 30;
    const cutoffMs = now.getTime() - cutoffDays * 86400000;

    const scansInScope = (data.qr_scans || []).filter((s) => {
      if (scanPropFilter !== "all" && s.property_id !== scanPropFilter) return false;
      if (scanRange === "today") return s.scanned_at.slice(0, 10) === todayPrefix;
      return new Date(s.scanned_at).getTime() >= cutoffMs;
    });

    const todayScans = (data.qr_scans || []).filter((s) => {
      if (scanPropFilter !== "all" && s.property_id !== scanPropFilter) return false;
      return s.scanned_at.slice(0, 10) === todayPrefix;
    }).length;

    const ordersInScope = data.tapserve_ledger.filter((l) => {
      if (scanPropFilter !== "all" && l.property_id !== scanPropFilter) return false;
      if (scanRange === "today") return l.created_at.slice(0, 10) === todayPrefix;
      return new Date(l.created_at).getTime() >= cutoffMs;
    }).length;

    const conversionPct =
      scansInScope.length > 0
        ? Math.min(100, Number(((ordersInScope / scansInScope.length) * 100).toFixed(1)))
        : 0;

    const leaderboardMap = new Map<string, { label: string; count: number; propertyName: string }>();
    scansInScope.forEach((s) => {
      const prop = data.properties.find((p) => p.id === s.property_id);
      const label = `${s.source_type === "room" ? "Room" : "Table"} ${s.source_code}`;
      const key = `${s.property_id}:${label}`;
      const prev = leaderboardMap.get(key);
      leaderboardMap.set(key, {
        label,
        propertyName: prop?.name || "Property",
        count: (prev?.count || 0) + 1,
      });
    });

    const leaderboard = Array.from(leaderboardMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const trendMap = new Map<string, number>();
    [...scansInScope]
      .sort((a, b) => a.scanned_at.localeCompare(b.scanned_at))
      .forEach((s) => {
        const day = s.scanned_at.slice(5, 10);
        trendMap.set(day, (trendMap.get(day) || 0) + 1);
      });
    const trend = Array.from(trendMap.entries()).map(([day, scans]) => ({ day, scans }));

    return {
      totalScans: scansInScope.length,
      todayScans,
      ordersInScope,
      conversionPct,
      leaderboard,
      trend,
    };
  }, [data, scanPropFilter, scanRange]);

  function copyCode(key: string, value: string) {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    notify("Copied to Clipboard", value);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  async function handleGlobalRateUpdate(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(globalRate || data?.settings.global_commission_rate || 3);
    const res = await fetch("/api/tapserve/commission-global", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        global_commission_rate: numeric,
        apply_to_existing: applyToExisting,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Update Failed", json.error || "Invalid rate", "error");
      return;
    }
    setRateEdits({});
    notify(
      "Global Commission Updated",
      `Default rate is now ${json.newRate}%${applyToExisting ? " (applied to all properties)" : ""}.`
    );
    await refreshData();
  }

  async function handlePropertyRateSave(prop: Property) {
    const val = Number(rateEdits[prop.id] ?? prop.commission_rate);
    const res = await fetch("/api/tapserve/properties", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: prop.id, commission_rate: val }),
    });
    if (!res.ok) {
      notify("Override Failed", "Enter a valid rate between 0% and 50%", "error");
      return;
    }
    notify("Rate Overridden", `${prop.name} commission set to ${val}%`);
    await refreshData();
  }

  async function handleToggleKillSwitch(prop: Property, targetStatus: "active" | "suspended", reason?: string) {
    const res = await fetch("/api/tapserve/properties", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: prop.id,
        status: targetStatus,
        suspension_reason: targetStatus === "suspended" ? reason : null,
      }),
    });
    if (!res.ok) {
      notify("Kill Switch Failed", "Could not update property status.", "error");
      return;
    }
    setSuspendTarget(null);
    notify(
      targetStatus === "suspended" ? "Property Suspended" : "Property Activated",
      `${prop.name} is now ${targetStatus.toUpperCase()}.`,
      targetStatus === "suspended" ? "error" : "success",
      true
    );
    await refreshData();
  }

  async function handleOnboard(e: React.FormEvent) {
    e.preventDefault();
    setOnboardError(null);
    setOnboardSaving(true);
    try {
      const res = await fetch("/api/tapserve/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...onboardForm,
          commission_rate: Number(onboardForm.commission_rate || 3),
          plans: onboardPlans,
        }),
      });
      const parsed = await parseApiResponse<{ property?: Property }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Check input fields.";
        setOnboardError(msg);
        notify("Onboarding Failed", msg, "error");
        return;
      }
      setOnboardForm({
        name: "",
        city: "Bharatpur",
        commission_rate: String(data?.settings.global_commission_rate ?? 3),
        status: "active",
        upi_id: "",
        contact_phone: "",
        contact_email: "",
        base_url: "https://tapserve.tkwebsolutions.in",
        room_range: "101-110",
        table_range: "T01-T06",
      });
      setOnboardOpen(false);
      notify(
        "Property Onboarded",
        `${parsed.data.property?.name || onboardForm.name} (${parsed.data.property?.property_code || "Synced"}) ready to sync.`,
        "success",
        true
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error onboarding property.";
      setOnboardError(msg);
      notify("Onboarding Failed", msg, "error");
    } finally {
      setOnboardSaving(false);
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setOrderError(null);
    setOrderSaving(true);
    try {
      const res = await fetch("/api/tapserve/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_order",
          property_id: orderForm.property_id || data?.properties[0]?.id,
          order_ref: orderForm.order_ref,
          base_total: Number(orderForm.base_total || 0),
          display_mrp_total: orderForm.display_mrp_total
            ? Number(orderForm.display_mrp_total)
            : undefined,
          guest_phone: orderForm.guest_phone.trim() || undefined,
          payment_mode: orderForm.payment_mode,
        }),
      });
      const parsed = await parseApiResponse<{
        entry?: { commission_amount: number; commission_rate_applied: number };
      }>(res);
      if (!parsed.ok) {
        const msg = parsed.error || "Invalid order details";
        setOrderError(msg);
        notify("Order Entry Failed", msg, "error");
        return;
      }
      setOrderForm({
        property_id: "",
        order_ref: "",
        base_total: "",
        display_mrp_total: "",
        guest_phone: "",
        payment_mode: "upi",
      });
      setOrderModalOpen(false);
      notify(
        "Order Logged",
        `Fee ₹${parsed.data.entry?.commission_amount ?? 0} calculated at ${parsed.data.entry?.commission_rate_applied ?? 0}%.`,
        "success",
        true
      );
      await refreshData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error recording order.";
      setOrderError(msg);
      notify("Order Entry Failed", msg, "error");
    } finally {
      setOrderSaving(false);
    }
  }

  async function handleClaimLoyaltyReward(propertyId: string, guestPhone: string, key: string) {
    setClaimingGuestKey(key);
    try {
      const res = await fetch("/api/tapserve/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim_loyalty",
          property_id: propertyId,
          guest_phone: guestPhone,
        }),
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify("Claim Failed", parsed.error || "Could not claim loyalty reward.", "error");
        return;
      }
      notify(
        "Loyalty Reward Claimed",
        `Redeemed ${data?.settings.loyalty_reward_offer || "Reward"} for ${guestPhone}.`,
        "success",
        true
      );
      await refreshData();
    } finally {
      setClaimingGuestKey(null);
    }
  }

  async function handleSettleEntry(ledgerId: string) {
    const res = await fetch("/api/tapserve/ledger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settle", ledger_id: ledgerId }),
    });
    if (res.ok) {
      notify("Entry Settled", "Ledger commission marked as settled.");
      await refreshData();
    }
  }

  async function handleSettleProperty(propertyId: string, name: string) {
    const res = await fetch("/api/tapserve/ledger", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "settle_property", property_id: propertyId }),
    });
    if (res.ok) {
      notify("Weekly Settlement Cleared", `All unpaid entries for ${name} marked settled.`);
      await refreshData();
    }
  }

  async function handleRecordPropertyPayment(payload: PaymentInputPayload) {
    if (!paymentTarget) return;
    const propUnpaid = (data?.tapserve_ledger || [])
      .filter((l) => l.property_id === paymentTarget.id && l.status === "unpaid")
      .reduce((s, l) => s + Number(l.commission_amount), 0);

    try {
      let settledLedger = false;
      if (propUnpaid > 0 && payload.amount >= propUnpaid && payload.status === "SUCCESS") {
        const res = await fetch("/api/tapserve/ledger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "settle_property", property_id: paymentTarget.id }),
        });
        const parsed = await parseApiResponse(res);
        if (!parsed.ok) {
          notify("Settlement Failed", parsed.error || "Could not settle property ledger.", "error");
          return;
        }
        settledLedger = true;
      }

      let cashbookNote = "";
      if (payload.sync_cashbook !== false && payload.status === "SUCCESS") {
        const planSummary =
          paymentTarget.plans?.map((p) => p.plan_name).filter(Boolean).join(", ") ||
          "TapServe Platform / Settlement";
        const cb = await syncPaymentToCashbook({
          amount: payload.amount,
          partyName: paymentTarget.name,
          vertical: "tapserve",
          method: payload.method,
          date: payload.date,
          notes: `${planSummary} | UTR: ${payload.utr_ref}`,
        });
        cashbookNote = cb.ok
          ? " + synced to Cashbook"
          : ` (Cashbook sync note: ${cb.error || "failed"})`;
      }

      setPaymentTarget(null);
      notify(
        settledLedger ? "Payment Recorded & Ledger Settled" : "TapServe Payment Recorded",
        `${formatINR(payload.amount)} logged for ${paymentTarget.name}${cashbookNote}.`,
        "success",
        true
      );
      await refreshData();
    } catch (err) {
      notify(
        "Payment Failed",
        err instanceof Error ? err.message : "Network error recording payment.",
        "error"
      );
    }
  }

  async function handleTestQrScan() {
    if (!data) return;
    const targetPropId = scanPropFilter !== "all" ? scanPropFilter : data.properties[0]?.id;
    if (!targetPropId) return;

    const res = await fetch("/api/tapserve/qr-scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        property_id: targetPropId,
        source_type: testScanType,
        source_code: testScanCode || (testScanType === "room" ? "101" : "T01"),
        device_type: "mobile",
      }),
    });
    if (!res.ok) {
      notify("Test Scan Failed", "Could not record test QR scan.", "error");
      return;
    }
    notify(
      "Test QR Scan Recorded",
      `${testScanType.toUpperCase()} #${testScanCode} scan logged + added to audit history.`,
      "info",
      true
    );
    await refreshData();
  }

  async function testLiveKillSwitchApi(prop: Property) {
    const res = await fetch(
      `/api/public/property-status?propertyId=${encodeURIComponent(prop.property_code)}&syncCode=${encodeURIComponent(prop.sync_code)}`,
      { cache: "no-store" }
    );
    const json = await res.json();
    setStatusCheckResult(JSON.stringify(json, null, 2));
  }

  async function exportTapServeReport(format: "xlsx" | "pdf", property?: Property) {
    if (!data) return;
    const ledgerRows = data.tapserve_ledger
      .filter((l) => !property || l.property_id === property.id)
      .map((l) => {
        const p = data.properties.find((pr) => pr.id === l.property_id);
        return [
          l.order_ref,
          p?.name || l.property_id,
          l.payment_mode.toUpperCase(),
          l.base_total,
          `${l.commission_rate_applied}%`,
          l.commission_amount,
          l.status.toUpperCase(),
          new Date(l.created_at).toLocaleString("en-IN"),
        ];
      });

    const scanRows = (data.qr_scans || [])
      .filter((s) => !property || s.property_id === property.id)
      .map((s) => {
        const p = data.properties.find((pr) => pr.id === s.property_id);
        return [
          p?.name || s.property_id,
          s.source_type.toUpperCase(),
          s.source_code,
          s.device_type.toUpperCase(),
          new Date(s.scanned_at).toLocaleString("en-IN"),
        ];
      });

    const scopeLabel = property ? `${property.name} (${property.property_code})` : "All Properties";

    const ledgerSheet = {
      name: "TapServe Ledger",
      headers: [
        "Order Ref",
        "Property",
        "Payment Mode",
        "Base Total (INR)",
        "Commission %",
        "Commission Due (INR)",
        "Status",
        "Date",
      ],
      rows: ledgerRows,
    };

    const scansSheet = {
      name: "QR Scans Analytics",
      headers: ["Property", "Source Type", "Room / Table", "Device", "Scanned At"],
      rows: scanRows,
    };

    if (format === "xlsx") {
      await exportExcelWorkbook({
        filename: property ? `TapServe-${property.property_code}` : "TapServe-All-Properties",
        reportTitle: `TapServe Report — ${scopeLabel}`,
        settings: data.settings,
        sheets: [ledgerSheet, scansSheet],
        audit: {
          vertical: "TapServe",
          scope: scopeLabel,
          rowCount: ledgerRows.length + scanRows.length,
        },
      });
      notify("Excel Exported", `${scopeLabel} (.xlsx) downloaded.`);
    } else {
      const unpaidSum = data.tapserve_ledger
        .filter((l) => (!property || l.property_id === property.id) && l.status === "unpaid")
        .reduce((s, l) => s + Number(l.commission_amount), 0);

      await exportBrandedPdfReport({
        title: `TapServe Operations Report`,
        subtitle: scopeLabel,
        settings: data.settings,
        summaryChips: [
          { label: "Total Orders", value: String(ledgerRows.length) },
          { label: "Commission Due", value: formatINR(unpaidSum) },
          { label: "Total QR Scans", value: String(scanRows.length) },
        ],
        sections: [ledgerSheet, scansSheet],
        audit: {
          vertical: "TapServe",
          scope: scopeLabel,
          rowCount: ledgerRows.length + scanRows.length,
        },
      });
    }
    await refreshData();
  }

  return (
    <AppShell
      title="TapServe Property, QR & Commission Control"
      subtitle="Onboard properties, manage QR codes & scan analytics, override commissions & export reports"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-6">
          {/* Internal TapServe Rate Card & Quote Builder */}
          <div className="glass-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#6E142C]">
                  TapServe Internal Rate Card ({tapserveCatalog.length} Packages)
                </h2>
                <p className="text-xs text-[#6B5A60]">
                  Client-safe pricing &amp; scope • Internal split (20% Agency Fund + 16%×5 equal member share) stays strictly inside Vault
                </p>
              </div>
              <button
                type="button"
                onClick={shareAllTapServeWhatsapp}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold shadow"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share Catalogue on WhatsApp
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {tapserveCatalog.map((pkg) => (
                <div
                  key={pkg.id}
                  className="rounded-xl border border-[#FDE2E7] bg-[#FFF8F9] p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-extrabold text-[#6E142C]">{pkg.plan_name}</p>
                      <span className="shrink-0 rounded-full bg-white border border-[#FDE2E7] px-2 py-0.5 text-[11px] font-black text-[#8B1E3F]">
                        ₹{pkg.default_unit_price.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5E4A51] mt-1 leading-relaxed">
                      {pkg.description}
                    </p>
                    {pkg.coverageNote && (
                      <p className="text-[10px] font-bold text-[#8B1E3F] mt-1">{pkg.coverageNote}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => copyTapServeQuote(pkg)}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-white border border-[#FDE2E7] px-2.5 py-1 text-[11px] font-bold text-[#6E142C] hover:bg-[#FFF1F3]"
                    >
                      {copiedPkgId === pkg.id ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedPkgId === pkg.id ? "Copied" : "Copy Quote"}
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Namaste! *TK Web Solutions — ${pkg.plan_name}*\nInvestment: ₹${pkg.default_unit_price.toLocaleString("en-IN")}\nIncludes: ${pkg.description}\n50% advance to confirm setup.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-[#8B1E3F] text-white px-2.5 py-1 text-[11px] font-bold hover:opacity-90"
                    >
                      WhatsApp
                    </a>
                    {(permissions.canGenerateCustomUpiLink || session.role === "super_admin") && (
                      <Link
                        href={`/finance?tab=upi_links&vertical=tapserve&service=${encodeURIComponent(
                          pkg.plan_name
                        )}&amount=${pkg.default_unit_price}`}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                      >
                        <QrCode className="h-3 w-3" />
                        UPI Link / QR
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5E4A51]">
              <span>
                <strong className="text-[#6E142C]">Internal Settlement Rule (Vault Only):</strong>{" "}
                20% Agency Fund retained first → remaining 80% split 16% each across Tarun, Krishna, Dinesh, Anirudh &amp; Prince.
              </span>
              <span>{TAPSERVE_CATALOG_TERMS[0]}</span>
            </div>
          </div>

          {/* Top Action & Global Commission Manager */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleGlobalRateUpdate}
              className="lg:col-span-2 glass-pink rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 rounded-2xl bg-[#8B1E3F] text-white flex items-center justify-center shadow">
                    <Sliders className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#6E142C]">
                      Global Dynamic Commission Manager
                    </h2>
                    <p className="text-xs text-[#6B5A60]">
                      Current Global Default:{" "}
                      <strong className="text-[#8B1E3F]">
                        {data.settings.global_commission_rate}%
                      </strong>{" "}
                      across future orders
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
                      placeholder={String(data.settings.global_commission_rate)}
                      value={globalRate}
                      onChange={(e) => setGlobalRate(e.target.value)}
                      className="w-28 rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-bold text-[#1F171A]"
                    />
                    <Percent className="h-3.5 w-3.5 text-[#8B1E3F] absolute right-3 top-3" />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
                  >
                    Update Global Rate
                  </button>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#4A3B40] cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyToExisting}
                  onChange={(e) => setApplyToExisting(e.target.checked)}
                  className="rounded accent-[#8B1E3F]"
                />
                Also overwrite custom commission rate on all existing properties
              </label>
            </form>

            {/* Settlement Split Card */}
            <div className="glass-card rounded-2xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B5A60]">
                  Weekly Settlement Split
                </h3>
                <Wallet className="h-4 w-4 text-[#8B1E3F]" />
              </div>
              <div className="grid grid-cols-2 gap-3 my-3">
                <div className="rounded-xl bg-[#FFF1F3] p-2.5">
                  <p className="text-[11px] text-[#6B5A60]">Unpaid UPI</p>
                  <p className="text-base font-extrabold text-[#8B1E3F]">
                    {formatINR(ledgerSummary.upiUnpaid)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FFF1F3] p-2.5">
                  <p className="text-[11px] text-[#6B5A60]">Unpaid Cash</p>
                  <p className="text-base font-extrabold text-[#6E142C]">
                    {formatINR(ledgerSummary.cashUnpaid)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6B5A60]">
                  Settled Total: <strong>{formatINR(ledgerSummary.totalSettled)}</strong>
                </span>
                <span className="font-bold text-[#8B1E3F]">
                  Net Due: {formatINR(ledgerSummary.totalUnpaid)}
                </span>
              </div>
            </div>
          </div>

          {/* Toolbar with All-Properties Export */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-extrabold text-[#1F171A] flex items-center gap-2">
              <Building2 className="h-5 w-5 text-[#8B1E3F]" />
              Onboarded Properties ({data.properties.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => exportTapServeReport("xlsx")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export Excel
              </button>
              <button
                onClick={() => exportTapServeReport("pdf")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3 py-2 text-xs font-bold text-[#6E142C]"
              >
                <Printer className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Export PDF
              </button>
              <button
                onClick={() => {
                  setOrderForm((f) => ({
                    ...f,
                    property_id: data.properties[0]?.id || "",
                    order_ref: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
                  }));
                  setOrderModalOpen(true);
                }}
                className="rounded-xl border border-[#8B1E3F] text-[#8B1E3F] hover:bg-[#FFF1F3] px-3.5 py-2 text-xs font-bold"
              >
                + Log Order
              </button>
              <button
                onClick={() => {
                  setOnboardForm((f) => ({
                    ...f,
                    commission_rate: String(data.settings.global_commission_rate),
                  }));
                  setOnboardOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Onboard Hotel / Cafe
              </button>
            </div>
          </div>

          {/* Properties Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.properties.map((prop) => {
              const propUnpaid = data.tapserve_ledger
                .filter((l) => l.property_id === prop.id && l.status === "unpaid")
                .reduce((s, l) => s + Number(l.commission_amount), 0);
              const propScanCount = (data.qr_scans || []).filter(
                (s) => s.property_id === prop.id
              ).length;
              const propInvoice = tapservePropertyToInvoice(prop, propUnpaid, data.settings);
              const propAdvance = computeAdvanceAmount(propInvoice);

              return (
                <div
                  key={prop.id}
                  className={`glass-card rounded-2xl p-5 space-y-4 ${
                    prop.status === "suspended" ? "border-[#8B1E3F]/50 bg-[#FFF1F3]/40" : ""
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-extrabold text-[#1F171A]">{prop.name}</h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            prop.status === "active"
                              ? "bg-emerald-100 text-emerald-800"
                              : prop.status === "trial"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-[#8B1E3F] text-white"
                          }`}
                        >
                          {prop.status}
                        </span>
                        <span className="rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-0.5 text-[10px] font-bold text-[#8B1E3F]">
                          {propScanCount} QR scans
                        </span>
                      </div>
                      <p className="text-xs text-[#6B5A60] mt-0.5">
                        {prop.city} • UPI: {prop.upi_id || "Not set"} • {prop.contact_phone || "—"}
                      </p>
                      {prop.status === "suspended" && prop.suspension_reason && (
                        <p className="text-xs font-semibold text-[#8B1E3F] mt-1">
                          Reason: {prop.suspension_reason}
                        </p>
                      )}
                      {prop.plans && prop.plans.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {prop.plans.map((pl, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-[#FFF1F3] border border-[#F3C6D0] px-2 py-0.5 text-[10px] font-bold text-[#6E142C]"
                            >
                              {pl.plan_name} ({formatINR(pl.amount)})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 1-Click Kill Switch */}
                    {prop.status === "suspended" ? (
                      <button
                        onClick={() => handleToggleKillSwitch(prop, "active")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold shrink-0"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Resume Active
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setSuspendTarget(prop);
                          setSuspendReason(data.settings.default_suspension_message);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-xs font-bold shrink-0"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Kill Switch
                      </button>
                    )}
                  </div>

                  {/* Property ID & Sync Code */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={() => copyCode(`id-${prop.id}`, prop.property_code)}
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-2 text-left hover:bg-[#FDE2E7]/60"
                    >
                      <div>
                        <p className="text-[10px] font-bold text-[#6B5A60]">PROPERTY_ID</p>
                        <p className="text-xs font-mono font-bold text-[#6E142C]">
                          {prop.property_code}
                        </p>
                      </div>
                      {copiedKey === `id-${prop.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#8B1E3F]" />
                      )}
                    </button>

                    <button
                      onClick={() => copyCode(`sync-${prop.id}`, prop.sync_code)}
                      className="flex items-center justify-between rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] px-3 py-2 text-left hover:bg-[#FDE2E7]/60"
                    >
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold text-[#6B5A60]">SYNC_CODE</p>
                        <p className="text-xs font-mono font-bold text-[#6E142C] truncate">
                          {prop.sync_code}
                        </p>
                      </div>
                      {copiedKey === `sync-${prop.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#8B1E3F] shrink-0" />
                      )}
                    </button>
                  </div>

                  {/* Per-Property Commission Override + QR Viewer + Per-Client Export */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#FFF1F3]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#6B5A60]">Rate:</span>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="50"
                        value={rateEdits[prop.id] ?? String(prop.commission_rate)}
                        onChange={(e) =>
                          setRateEdits((prev) => ({ ...prev, [prop.id]: e.target.value }))
                        }
                        className="w-16 rounded-lg border border-[#FDE2E7] bg-white px-2 py-1 text-xs font-bold"
                      />
                      <button
                        onClick={() => handlePropertyRateSave(prop)}
                        className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-2.5 py-1 text-xs font-bold text-[#8B1E3F]"
                      >
                        Override %
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => setQrModalProperty(prop)}
                        className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-2.5 py-1 text-[11px] font-bold"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        View & Download QRs
                      </button>
                      <button
                        onClick={() => exportTapServeReport("xlsx", prop)}
                        className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[11px] font-bold text-[#6E142C]"
                        title="Export Property Excel"
                      >
                        .xlsx
                      </button>
                      <button
                        onClick={() => exportTapServeReport("pdf", prop)}
                        className="rounded-lg bg-[#FFF1F3] border border-[#FDE2E7] px-2 py-1 text-[11px] font-bold text-[#6E142C]"
                        title="Export Property PDF"
                      >
                        PDF
                      </button>
                      <button
                        onClick={() => testLiveKillSwitchApi(prop)}
                        className="rounded-lg border border-[#FDE2E7] px-2 py-1 text-[11px] font-semibold text-[#4A3B40] hover:bg-[#FFF1F3]"
                      >
                        Live API
                      </button>
                      {propUnpaid > 0 && (
                        <button
                          onClick={() => handleSettleProperty(prop.id, prop.name)}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                        >
                          Settle {formatINR(propUnpaid)}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setPaymentModalTab("record");
                          setPaymentModalPreset("full");
                          setPaymentTarget(prop);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                      >
                        <IndianRupee className="h-3 w-3" />
                        + Record Payment
                      </button>
                      {propAdvance > 0 && (
                        <button
                          onClick={() => {
                            setPaymentModalTab("advance_request");
                            setPaymentModalPreset("advance50");
                            setPaymentTarget(prop);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white px-2.5 py-1 text-[11px] font-bold shadow-sm"
                          title="Send 50% Advance Payment Request or record 50% advance"
                        >
                          <Sparkles className="h-3 w-3" />
                          50% Advance ({formatINR(propAdvance)})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 1-Tap Settlement Mail & WhatsApp */}
                  <div className="pt-2 border-t border-[#FFF1F3]">
                    <ClientCommunicationActions
                      invoice={propInvoice}
                      settings={data.settings}
                      onDone={refreshData}
                      notify={notify}
                      compact
                      showAdvanceActions
                      sourceType="client"
                      clientTable="properties"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {statusCheckResult && (
            <div className="glass-card rounded-2xl p-4 border border-[#8B1E3F]/30">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-[#8B1E3F] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" />
                  Live Response from GET /api/public/property-status
                </p>
                <button
                  onClick={() => setStatusCheckResult(null)}
                  className="text-xs text-[#6B5A60] hover:text-[#8B1E3F]"
                >
                  Dismiss
                </button>
              </div>
              <pre className="text-xs font-mono bg-[#FFF1F3] rounded-xl p-3 overflow-x-auto text-[#1F171A]">
                {statusCheckResult}
              </pre>
            </div>
          )}

          {/* QR Scans Analytics Section */}
          {qrAnalytics && (
            <div className="glass-card rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#1F171A] flex items-center gap-2">
                    <Activity className="h-5 w-5 text-[#8B1E3F]" />
                    QR Scans Analytics & Conversion
                  </h2>
                  <p className="text-xs text-[#6B5A60]">
                    Real-time room & table QR scan telemetry ingested via POST /api/public/qr-scan
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={scanPropFilter}
                    onChange={(e) => setScanPropFilter(e.target.value)}
                    className="rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-bold text-[#6E142C]"
                  >
                    <option value="all">All Properties</option>
                    {data.properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] p-0.5">
                    {(
                      [
                        { id: "today", label: "Today" },
                        { id: "7d", label: "7 Days" },
                        { id: "30d", label: "30 Days" },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        onClick={() => setScanRange(r.id)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                          scanRange === r.id
                            ? "bg-[#8B1E3F] text-white"
                            : "text-[#6E142C]"
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>

                  {/* Test QR Scan Controls */}
                  <div className="flex items-center gap-1 bg-[#FFF1F3] border border-[#FDE2E7] rounded-xl p-1">
                    <select
                      value={testScanType}
                      onChange={(e) => setTestScanType(e.target.value as "room" | "table")}
                      className="rounded-lg bg-white px-2 py-1 text-[11px] font-bold"
                    >
                      <option value="room">Room</option>
                      <option value="table">Table</option>
                    </select>
                    <input
                      value={testScanCode}
                      onChange={(e) => setTestScanCode(e.target.value)}
                      className="w-14 rounded-lg bg-white px-2 py-1 text-[11px] font-mono font-bold"
                      placeholder="101"
                    />
                    <button
                      onClick={handleTestQrScan}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-2.5 py-1 text-[11px] font-bold"
                    >
                      <Sparkles className="h-3 w-3" />
                      Test QR Scan
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
                  <p className="text-[11px] font-semibold text-[#6B5A60]">Total QR Scans</p>
                  <p className="text-2xl font-extrabold text-[#1F171A] mt-1">
                    {qrAnalytics.totalScans}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
                  <p className="text-[11px] font-semibold text-[#6B5A60]">Today&apos;s Scans</p>
                  <p className="text-2xl font-extrabold text-[#8B1E3F] mt-1">
                    {qrAnalytics.todayScans}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
                  <p className="text-[11px] font-semibold text-[#6B5A60]">
                    Scan → Order Conversion
                  </p>
                  <p className="text-2xl font-extrabold text-emerald-700 mt-1">
                    {qrAnalytics.conversionPct}%
                  </p>
                  <p className="text-[10px] text-[#6B5A60]">
                    {qrAnalytics.ordersInScope} orders / {qrAnalytics.totalScans} scans
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FFF1F3]/80 border border-[#FDE2E7] p-3.5">
                  <p className="text-[11px] font-semibold text-[#6B5A60]">Top Spot</p>
                  <p className="text-lg font-extrabold text-[#6E142C] mt-1 truncate">
                    {qrAnalytics.leaderboard[0]?.label || "—"}
                  </p>
                  <p className="text-[10px] text-[#6B5A60]">
                    {qrAnalytics.leaderboard[0]
                      ? `${qrAnalytics.leaderboard[0].count} scans`
                      : "No scans in range"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 h-56">
                  {chartsReady && (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={qrAnalytics.trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#FDE2E7" />
                        <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#4A3B40" }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#4A3B40" }} />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="scans"
                          name="QR Scans"
                          stroke="#8B1E3F"
                          strokeWidth={2.5}
                          fill="#FDE2E7"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-4 space-y-2.5">
                  <h3 className="text-xs font-extrabold text-[#6E142C] uppercase tracking-wider">
                    Top Scanned Rooms & Tables
                  </h3>
                  {qrAnalytics.leaderboard.map((row, idx) => (
                    <div
                      key={`${row.propertyName}-${row.label}`}
                      className="flex items-center justify-between text-xs bg-white rounded-xl px-3 py-2 border border-[#FDE2E7]"
                    >
                      <span className="font-bold text-[#1F171A] truncate">
                        #{idx + 1} {row.label}{" "}
                        <span className="font-normal text-[#6B5A60]">• {row.propertyName}</span>
                      </span>
                      <span className="shrink-0 font-extrabold text-[#8B1E3F]">
                        {row.count} scans
                      </span>
                    </div>
                  ))}
                  {qrAnalytics.leaderboard.length === 0 && (
                    <p className="text-xs text-[#6B5A60] py-4 text-center">
                      No QR scans recorded for this selection.
                    </p>
                  )}

                  <div className="pt-2 border-t border-[#FDE2E7] space-y-1.5">
                    <p className="text-[10px] font-extrabold text-[#6E142C] uppercase tracking-wider">
                      Latest Scan Activity (IST)
                    </p>
                    {(data.qr_scans || [])
                      .filter((s) => scanPropFilter === "all" || s.property_id === scanPropFilter)
                      .slice(0, 3)
                      .map((s) => {
                        const prop = data.properties.find((p) => p.id === s.property_id);
                        return (
                          <div
                            key={s.id}
                            className="flex items-center justify-between text-[11px] text-[#5E4A51]"
                          >
                            <span className="truncate">
                              <strong className="text-[#1F171A]">
                                {s.source_type === "room" ? "Room" : "Table"} {s.source_code}
                              </strong>{" "}
                              ({prop?.name.split(" ")[0] || "Property"})
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-[#8B1E3F]">
                              {formatIstRelativeAndExact(s.scanned_at)}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Weekly Settlement Ledger */}
          <div className="glass-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-extrabold text-[#1F171A]">
                TapServe Commission Ledger
              </h2>
              <div className="flex items-center gap-1.5">
                {(["all", "unpaid", "settled"] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setLedgerFilter(tab)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                      ledgerFilter === tab
                        ? "bg-[#8B1E3F] text-white"
                        : "bg-[#FFF1F3] text-[#6E142C]"
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#FDE2E7] text-[#6B5A60]">
                    <th className="py-2.5 px-3">Order Ref</th>
                    <th className="py-2.5 px-3">Property</th>
                    <th className="py-2.5 px-3">Guest Phone</th>
                    <th className="py-2.5 px-3">Time (IST)</th>
                    <th className="py-2.5 px-3">MRP / Disc</th>
                    <th className="py-2.5 px-3">Base Bill</th>
                    <th className="py-2.5 px-3">Fee Rule</th>
                    <th className="py-2.5 px-3">Platform Fee</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#FFF1F3]">
                  {data.tapserve_ledger
                    .filter((l) => ledgerFilter === "all" || l.status === ledgerFilter)
                    .map((entry) => {
                      const prop = data.properties.find((p) => p.id === entry.property_id);
                      const basePrice = Number(entry.base_price_total ?? entry.base_total ?? 0);
                      const displayMrp = Number(entry.display_mrp_total ?? basePrice);
                      const disc = Number(entry.discount_given ?? Math.max(0, displayMrp - basePrice));
                      const feeAmt = Number(entry.platform_fee_applied ?? entry.commission_amount ?? 0);
                      const minBill = Number(data.settings.min_order_bill_for_fee ?? 500);
                      return (
                        <tr key={entry.id} className="hover:bg-[#FFF1F3]/40">
                          <td className="py-2.5 px-3 font-mono font-bold text-[#1F171A]">
                            {entry.order_ref}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">
                            {prop?.name || entry.property_id}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#5E4A51]">
                            {entry.guest_phone || "—"}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#5E4A51] whitespace-nowrap">
                            {formatIstRelativeAndExact(entry.created_at)}
                          </td>
                          <td className="py-2.5 px-3 text-[11px]">
                            {disc > 0 ? (
                              <span>
                                <span className="line-through text-[#9A858C]">{formatINR(displayMrp)}</span>{" "}
                                <span className="text-emerald-700 font-bold">-{formatINR(disc)}</span>
                              </span>
                            ) : (
                              formatINR(displayMrp)
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">{formatINR(basePrice)}</td>
                          <td className="py-2.5 px-3">
                            {basePrice < minBill && feeAmt === 0 ? (
                              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                0% (&lt; ₹{minBill})
                              </span>
                            ) : (
                              <span>{entry.commission_rate_applied}%</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-[#8B1E3F]">
                            {formatINR(feeAmt)}
                          </td>
                          <td className="py-2.5 px-3 uppercase font-semibold">
                            {entry.payment_mode}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                entry.status === "settled"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-[#FFF1F3] text-[#8B1E3F]"
                              }`}
                            >
                              {entry.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {entry.status === "unpaid" ? (
                              <button
                                onClick={() => handleSettleEntry(entry.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-bold"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Mark Settled
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#6B5A60]">Cleared</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5-Point Guest Loyalty Tracker */}
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#1F171A] flex items-center gap-2">
                  <Gift className="h-5 w-5 text-[#8B1E3F]" />
                  Guest Loyalty Tracker ({data.settings.loyalty_target_points ?? 5}-Point Engine)
                </h2>
                <p className="text-xs text-[#6B5A60]">
                  Active Reward: <strong className="text-[#8B1E3F]">{data.settings.loyalty_reward_offer || "10% OFF next bill"}</strong> • Synced via POST /api/public/tapserve-order
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[#9A858C] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={loyaltySearch}
                    onChange={(e) => setLoyaltySearch(e.target.value)}
                    placeholder="Search guest phone..."
                    className="rounded-xl border border-[#FDE2E7] bg-white pl-8 pr-3 py-1.5 text-xs text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
                  />
                </div>
                <select
                  value={loyaltyPropFilter}
                  onChange={(e) => setLoyaltyPropFilter(e.target.value)}
                  className="rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-bold text-[#6E142C]"
                >
                  <option value="all">All Properties</option>
                  {data.properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {guestLoyaltyList.length === 0 ? (
              <div className="rounded-2xl bg-[#FFF1F3]/60 border border-[#FDE2E7] p-6 text-center text-xs text-[#6B5A60]">
                No guest loyalty points recorded yet. Orders synced with a <code>guest_phone</code> appear here automatically.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {guestLoyaltyList.map((g) => {
                  const pct = Math.min(100, Math.round((g.cyclePoints / g.target) * 100));
                  return (
                    <div
                      key={g.key}
                      className="rounded-2xl bg-white border border-[#FDE2E7] p-4 space-y-2.5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-mono font-extrabold text-[#1F171A] flex items-center gap-1.5">
                            <Phone className="h-3.5 w-3.5 text-[#8B1E3F]" />
                            {g.guestPhone}
                          </p>
                          <p className="text-[11px] text-[#6B5A60]">{g.propertyName}</p>
                        </div>
                        {g.availableToClaim > 0 ? (
                          <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                            {g.availableToClaim} REWARD READY
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-extrabold text-[#8B1E3F]">
                            {g.cyclePoints} / {g.target} PTS
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-bold text-[#4A3B40]">
                          <span>Progress ({g.cyclePoints} / {g.target} Points)</span>
                          <span className="text-[#8B1E3F]">{pct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#FFF1F3] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              g.availableToClaim > 0
                                ? "bg-emerald-600"
                                : "bg-gradient-to-r from-[#8B1E3F] to-[#6E142C]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[#6B5A60] pt-1 border-t border-[#FFF1F3]">
                        <span>
                          Unlocked: <strong className="text-[#1F171A]">{g.unlockedRewards}</strong> •
                          Claimed: <strong className="text-emerald-700">{g.claimedRewards}</strong>
                        </span>
                        <span>{g.ordersCount} orders ({formatINR(g.totalSpent)})</span>
                      </div>

                      {g.availableToClaim > 0 && (
                        <button
                          type="button"
                          disabled={claimingGuestKey === g.key}
                          onClick={() =>
                            handleClaimLoyaltyReward(g.propertyId, g.guestPhone, g.key)
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] hover:opacity-95 text-white py-2 text-xs font-bold disabled:opacity-60"
                        >
                          {claimingGuestKey === g.key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Gift className="h-3.5 w-3.5" />
                          )}
                          Claim Reward ({data.settings.loyalty_reward_offer || "10% OFF"})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {qrModalProperty && data && (
        <TapServeQrModal
          property={qrModalProperty}
          settings={data.settings}
          onClose={() => setQrModalProperty(null)}
          onSaved={refreshData}
          notify={notify}
        />
      )}

      {paymentTarget && data && (() => {
        const unpaid = data.tapserve_ledger
          .filter((l) => l.property_id === paymentTarget.id && l.status === "unpaid")
          .reduce((s, l) => s + Number(l.commission_amount), 0);
        const inv = tapservePropertyToInvoice(paymentTarget, unpaid, data.settings);
        return (
          <RecordPaymentModal
            title={paymentTarget.name}
            suggestedAmount={inv.total_amount}
            totalValue={inv.total_amount}
            paidAmount={0}
            invoice={inv}
            settings={data.settings}
            notify={notify}
            onDone={refreshData}
            initialTab={paymentModalTab}
            defaultPreset={paymentModalPreset}
            onClose={() => setPaymentTarget(null)}
            onSubmit={handleRecordPropertyPayment}
          />
        );
      })()}

      {/* Onboard Property Modal */}
      {onboardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleOnboard}
            className="w-full max-w-2xl bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3 my-8"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Onboard New TapServe Property
            </h3>
            {onboardError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{onboardError}</span>
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Hotel / Cafe Name
              </label>
              <input
                required
                placeholder="e.g. Hotel Amar Palace"
                value={onboardForm.name}
                onChange={(e) => setOnboardForm((f) => ({ ...f, name: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  City
                </label>
                <input
                  required
                  placeholder="Bharatpur"
                  value={onboardForm.city}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, city: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Commission Rate (%)
                </label>
                <input
                  required
                  type="number"
                  step="0.1"
                  value={onboardForm.commission_rate}
                  onChange={(e) =>
                    setOnboardForm((f) => ({ ...f, commission_rate: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Ordering Base URL
              </label>
              <input
                type="url"
                placeholder="https://tapserve.tkwebsolutions.in"
                value={onboardForm.base_url}
                onChange={(e) => setOnboardForm((f) => ({ ...f, base_url: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Room Range
                </label>
                <input
                  placeholder="101-120"
                  value={onboardForm.room_range}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, room_range: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Table Range
                </label>
                <input
                  placeholder="T01-T10"
                  value={onboardForm.table_range}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, table_range: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Property UPI ID
                </label>
                <input
                  placeholder="hotel@okicici"
                  value={onboardForm.upi_id}
                  onChange={(e) => setOnboardForm((f) => ({ ...f, upi_id: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Phone / WhatsApp
                </label>
                <input
                  placeholder="+91 98290..."
                  value={onboardForm.contact_phone}
                  onChange={(e) =>
                    setOnboardForm((f) => ({ ...f, contact_phone: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Contact Email (Optional)
              </label>
              <input
                type="email"
                placeholder="desk@hotel.in"
                value={onboardForm.contact_email}
                onChange={(e) =>
                  setOnboardForm((f) => ({ ...f, contact_email: e.target.value }))
                }
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <ComboPlanRows
              title="TapServe Setup & Add-on Services"
              defaultVertical="tapserve"
              allowEmpty
              plans={onboardPlans}
              onChange={setOnboardPlans}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={onboardSaving}
                onClick={() => setOnboardOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={onboardSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {onboardSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {onboardSaving ? "Onboarding..." : "Generate IDs & Onboard"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Suspend Reason Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-4">
            <h3 className="text-base font-extrabold text-[#8B1E3F]">
              Activate Kill Switch — {suspendTarget.name}
            </h3>
            <p className="text-xs text-[#6B5A60]">
              Client TapServe apps polling <code>/api/public/property-status</code> will immediately lock ordering and display this reason.
            </p>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Suspension Notice Displayed to Guests
              </label>
              <textarea
                rows={2}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Reason (e.g. Weekly settlement overdue)"
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setSuspendTarget(null)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                onClick={() =>
                  handleToggleKillSwitch(suspendTarget, "suspended", suspendReason)
                }
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Confirm Suspend
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log TapServe Order Modal */}
      {orderModalOpen && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateOrder}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Log TapServe Order to Ledger
            </h3>
            {orderError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{orderError}</span>
              </div>
            )}
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Select Property
              </label>
              <select
                value={orderForm.property_id}
                onChange={(e) => setOrderForm((f) => ({ ...f, property_id: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
              >
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.commission_rate}%)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Order Reference ID
              </label>
              <input
                required
                placeholder="e.g. ORD-AM-9045"
                value={orderForm.order_ref}
                onChange={(e) => setOrderForm((f) => ({ ...f, order_ref: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Hotel Base Bill (₹) *
                </label>
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="e.g. 650"
                  value={orderForm.base_total}
                  onChange={(e) => setOrderForm((f) => ({ ...f, base_total: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Display MRP Total (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="Optional (e.g. 715)"
                  value={orderForm.display_mrp_total}
                  onChange={(e) =>
                    setOrderForm((f) => ({ ...f, display_mrp_total: e.target.value }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Guest Phone (Loyalty)
                </label>
                <input
                  placeholder="+91 98290..."
                  value={orderForm.guest_phone}
                  onChange={(e) => setOrderForm((f) => ({ ...f, guest_phone: e.target.value }))}
                  className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Payment Mode
                </label>
                <select
                  value={orderForm.payment_mode}
                  onChange={(e) =>
                    setOrderForm((f) => ({ ...f, payment_mode: e.target.value as "upi" | "cash" }))
                  }
                  className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                </select>
              </div>
            </div>
            <p className="text-[11px] text-[#6B5A60] bg-[#FFF1F3] rounded-xl px-3 py-2 border border-[#FDE2E7]">
              Platform Fee Rule: Bills below <strong>₹{data.settings.min_order_bill_for_fee ?? 500}</strong> incur <strong>₹0</strong> fee; bills &ge; ₹{data.settings.min_order_bill_for_fee ?? 500} apply property rate.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={orderSaving}
                onClick={() => setOrderModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={orderSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                {orderSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {orderSaving ? "Saving..." : "Record Order"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
