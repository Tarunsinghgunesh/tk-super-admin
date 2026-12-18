"use client";

import React, { useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, Printer, QrCode, Save, X } from "lucide-react";
import { logPngExportAudit } from "@/lib/exportUtils";
import { AppSettings, Property } from "@/types/vault";

interface QrItem {
  kind: "room" | "table";
  code: string;
  label: string;
  url: string;
}

function expandRange(raw: string, fallbackPrefix = ""): string[] {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const out: string[] = [];

  for (const part of parts) {
    const match = part.match(/^([A-Za-z]*)(\d+)\s*-\s*([A-Za-z]*)(\d+)$/);
    if (match) {
      const prefix = match[1] || match[3] || fallbackPrefix;
      const startStr = match[2];
      const endStr = match[4];
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      const padLen = startStr.length;
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start && end - start <= 150) {
        for (let n = start; n <= end; n++) {
          out.push(`${prefix}${String(n).padStart(padLen, "0")}`);
        }
        continue;
      }
    }
    out.push(part);
  }
  return Array.from(new Set(out)).slice(0, 160);
}

export function TapServeQrModal({
  property,
  settings,
  onClose,
  onSaved,
  notify,
}: {
  property: Property;
  settings: AppSettings;
  onClose: () => void;
  onSaved: () => Promise<void>;
  notify: (title: string, description?: string, tone?: "success" | "error" | "info") => void;
}) {
  const [baseUrl, setBaseUrl] = useState(property.base_url || "https://tapserve.tkwebsolutions.in");
  const [roomRange, setRoomRange] = useState(property.room_range || "101-112");
  const [tableRange, setTableRange] = useState(property.table_range || "T01-T08");
  const [saving, setSaving] = useState(false);
  const [activeFilter, setActiveFilter] = useState<"all" | "room" | "table">("all");
  const svgRefs = useRef<Record<string, SVGSVGElement | null>>({});

  const qrItems = useMemo<QrItem[]>(() => {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const rooms = expandRange(roomRange).map((code) => ({
      kind: "room" as const,
      code,
      label: `ROOM #${code}`,
      url: `${cleanBase}/order/room/${encodeURIComponent(code)}`,
    }));
    const tables = expandRange(tableRange).map((code) => ({
      kind: "table" as const,
      code,
      label: `TABLE #${code}`,
      url: `${cleanBase}/order/table/${encodeURIComponent(code)}`,
    }));
    return [...rooms, ...tables];
  }, [baseUrl, roomRange, tableRange]);

  const visibleItems = useMemo(
    () => qrItems.filter((i) => activeFilter === "all" || i.kind === activeFilter),
    [qrItems, activeFilter]
  );

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/tapserve/properties", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: property.id,
          base_url: baseUrl,
          room_range: roomRange,
          table_range: tableRange,
        }),
      });
      if (!res.ok) {
        notify("Save Failed", "Verify base URL (https://...) and range format.", "error");
        return;
      }
      notify("QR Config Saved", `${property.name} QR URLs updated.`);
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadPng(item: QrItem) {
    const svgEl = svgRefs.current[`${item.kind}-${item.code}`];
    if (!svgEl) return;

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgEl);
    const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = async () => {
      // 3x High-Res Poster Canvas (900 x 1140)
      const W = 900;
      const H = 1140;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // White card background
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, W, H);

      // Blush border
      ctx.strokeStyle = "#FDE2E7";
      ctx.lineWidth = 12;
      ctx.strokeRect(18, 18, W - 36, H - 36);

      // Top Royal Maroon Header
      const grad = ctx.createLinearGradient(0, 0, W, 220);
      grad.addColorStop(0, "#8B1E3F");
      grad.addColorStop(1, "#6E142C");
      ctx.fillStyle = grad;
      ctx.fillRect(18, 18, W - 36, 195);

      ctx.fillStyle = "#FDE2E7";
      ctx.font = "bold 26px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("SCAN TO ORDER • TAPSERVE", W / 2, 82);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 42px sans-serif";
      ctx.fillText(property.name.slice(0, 28), W / 2, 146);

      // QR White Quiet Zone
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(130, 255, 640, 640);
      ctx.drawImage(img, 150, 275, 600, 600);

      // Room / Table Badge
      ctx.fillStyle = "#FFF1F3";
      ctx.fillRect(160, 915, W - 320, 88);
      ctx.strokeStyle = "#8B1E3F";
      ctx.lineWidth = 4;
      ctx.strokeRect(160, 915, W - 320, 88);

      ctx.fillStyle = "#6E142C";
      ctx.font = "bold 44px sans-serif";
      ctx.fillText(item.label, W / 2, 974);

      // Footer Branding
      ctx.fillStyle = "#6B5A60";
      ctx.font = "600 22px sans-serif";
      ctx.fillText(`Crafted by ${settings.company_name} • ${settings.company_website}`, W / 2, 1068);

      const pngUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = `${property.property_code}-${item.kind}-${item.code}.png`;
      link.click();
      URL.revokeObjectURL(url);

      await logPngExportAudit({
        vertical: "TapServe QR",
        scope: `${property.name} ${item.label}`,
        rowCount: 1,
      });
      notify("QR Downloaded", `${item.label} saved as 3x PNG.`);
    };
    img.src = url;
  }

  async function handlePrintAllPdf() {
    const cardsHtml = visibleItems
      .map((item) => {
        const svgEl = svgRefs.current[`${item.kind}-${item.code}`];
        const svgMarkup = svgEl ? new XMLSerializer().serializeToString(svgEl) : "";
        return `
          <div class="qr-card">
            <div class="qr-top">
              <div class="qr-sub">SCAN TO ORDER</div>
              <div class="qr-hotel">${property.name.replace(/</g, "&lt;")}</div>
            </div>
            <div class="qr-box">${svgMarkup}</div>
            <div class="qr-badge">${item.label}</div>
            <div class="qr-foot">Crafted by ${settings.company_name}</div>
          </div>
        `;
      })
      .join("");

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${property.name} — TapServe QR Pack</title>
  <style>
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page { size: A4 portrait; margin: 10mm; }
    body { font-family: "Plus Jakarta Sans", Arial, sans-serif; margin: 0; background: #fff; color: #1F171A; }
    .sheet-head { display: flex; justify-content: space-between; align-items: center; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 2px solid #8B1E3F; }
    .sheet-head h1 { margin: 0; font-size: 16px; color: #6E142C; }
    .sheet-head span { font-size: 11px; color: #6B5A60; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    .qr-card { break-inside: avoid; border: 2px solid #FDE2E7; border-radius: 14px; overflow: hidden; text-align: center; background: #fff; }
    .qr-top { background: #8B1E3F; color: #fff; padding: 8px 6px; }
    .qr-sub { font-size: 8px; letter-spacing: 0.08em; color: #FDE2E7; font-weight: 700; }
    .qr-hotel { font-size: 11px; font-weight: 800; margin-top: 2px; }
    .qr-box { padding: 10px; background: #fff; display: flex; justify-content: center; }
    .qr-box svg { width: 132px; height: 132px; }
    .qr-badge { margin: 0 12px 6px; padding: 5px; background: #FFF1F3; border: 1px solid #8B1E3F; border-radius: 8px; font-size: 12px; font-weight: 800; color: #6E142C; }
    .qr-foot { font-size: 8px; color: #6B5A60; padding-bottom: 8px; }
  </style>
</head>
<body>
  <div class="sheet-head">
    <h1>${property.name} (${property.property_code}) — QR Standee Pack</h1>
    <span>${settings.company_name} • ${visibleItems.length} QR Codes</span>
  </div>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 1500);
      }, 300);
    }

    await fetch("/api/audit/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        vertical: "TapServe QR Pack",
        format: "pdf",
        scope: `${property.name} (${visibleItems.length} QRs)`,
        row_count: visibleItems.length,
      }),
    }).catch(() => undefined);
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[90vh] bg-white rounded-3xl shadow-2xl border border-[#FDE2E7] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <QrCode className="h-6 w-6 text-[#FDE2E7]" />
            <div>
              <h3 className="text-base font-extrabold">
                {property.name} — QR Code Viewer & Downloader
              </h3>
              <p className="text-xs text-[#FDE2E7]">
                {property.property_code} • Error Correction Level H • {qrItems.length} Live QRs
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrintAllPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#6E142C] hover:bg-[#FFF1F3] px-3.5 py-2 text-xs font-extrabold"
            >
              <Printer className="h-4 w-4" />
              Print / Save All PDF
            </button>
            <button
              onClick={onClose}
              className="rounded-xl p-1.5 hover:bg-white/15"
              aria-label="Close QR Modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Configuration Bar */}
        <form
          onSubmit={handleSaveConfig}
          className="px-6 py-3.5 bg-[#FFF1F3] border-b border-[#FDE2E7] grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-5">
            <label className="block text-[10px] font-bold uppercase text-[#6E142C] mb-1">
              Property Ordering Base URL
            </label>
            <input
              required
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[10px] font-bold uppercase text-[#6E142C] mb-1">
              Room Range (e.g. 101-140)
            </label>
            <input
              value={roomRange}
              onChange={(e) => setRoomRange(e.target.value)}
              placeholder="101-120"
              className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[10px] font-bold uppercase text-[#6E142C] mb-1">
              Table Range
            </label>
            <input
              value={tableRange}
              onChange={(e) => setTableRange(e.target.value)}
              placeholder="T01-T10"
              className="w-full rounded-xl border border-[#FDE2E7] bg-white px-3 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-2 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving..." : "Save Config"}
            </button>
          </div>
        </form>

        {/* Filter Tabs */}
        <div className="px-6 py-2.5 border-b border-[#FFF1F3] flex items-center justify-between">
          <div className="flex gap-1.5">
            {(["all", "room", "table"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveFilter(tab)}
                className={`rounded-lg px-3 py-1 text-xs font-bold capitalize ${
                  activeFilter === tab
                    ? "bg-[#8B1E3F] text-white"
                    : "bg-[#FFF1F3] text-[#6E142C]"
                }`}
              >
                {tab === "all" ? `All (${qrItems.length})` : `${tab}s`}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[#6B5A60] hidden sm:block">
            Downloads export at 3x resolution (900×1140 PNG) with quiet-zone framing
          </p>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {visibleItems.map((item) => (
            <div
              key={`${item.kind}-${item.code}`}
              className="rounded-2xl border border-[#FDE2E7] bg-white shadow-sm overflow-hidden flex flex-col justify-between"
            >
              <div className="bg-[#8B1E3F] text-white px-3 py-2 text-center">
                <p className="text-[9px] uppercase tracking-widest text-[#FDE2E7] font-bold">
                  {property.name}
                </p>
                <p className="text-xs font-extrabold">{item.label}</p>
              </div>
              <div className="p-4 flex flex-col items-center justify-center bg-white">
                <QRCodeSVG
                  ref={(el) => {
                    svgRefs.current[`${item.kind}-${item.code}`] = el;
                  }}
                  value={item.url}
                  size={148}
                  level="H"
                  includeMargin
                  bgColor="#FFFFFF"
                  fgColor="#1F171A"
                />
                <p className="text-[10px] font-mono text-[#6B5A60] truncate max-w-full mt-1">
                  /{item.kind}/{item.code}
                </p>
              </div>
              <div className="px-3 pb-3">
                <button
                  onClick={() => handleDownloadPng(item)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FFF1F3] hover:bg-[#FDE2E7] text-[#6E142C] py-2 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PNG (3x)
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
