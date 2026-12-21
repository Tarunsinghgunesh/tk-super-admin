import { TEAM_ROSTER } from "./rbac";
import { TeamMember } from "@/types/vault";

export interface TeamAgreementTemplate {
  memberId: string;
  memberName: TeamMember;
  memberEmail: string;
  roleLabel: string;
  title: string;
  payoutNotes: string;
  clauses: string[];
  terms: string;
}

const CORE_GOVERNANCE_RULES = [
  "1. Agency-First Payment & Settlement Policy: All client advances, retainers, and milestone payments must be collected exclusively into official TK Web Solutions accounts or approved agency UPI IDs first. A mandatory 20% Agency Fund reserve is retained on client inflows before team shares or commissions are calculated and disbursed internally.",
  "2. Zero Direct Collection / Bypass Prohibition: Team members shall never demand, accept, or divert client payments into personal UPI IDs or cash without prior written Super Admin approval and immediate entry in the TK Vault ledger.",
  "3. Confidentiality & Non-Disclosure (NDA): Client pricing sheets, lead databases, Razorpay/Supabase/Resend credentials, internal profit splits, raw creative scripts, and strategic proposals are strictly confidential. Access terminates immediately if a member account is switched OFF by Super Admin.",
  "4. Intellectual Property (IP) Ownership: All websites, source code, NFC menus, edited reels, raw camera footage, Meta Ads creatives, client lists, and documentation created during engagement remain the exclusive property of TK Web Solutions.",
  "5. Bike Petrol & Running KM Policy: Any official client visit, shoot travel, or office errand fuel reimbursement requires prior logging in Vault Bike Petrol & KM Tracker with exact start KM, end KM, petrol spend (INR), and linked purpose/shoot.",
  "6. Notice Period, Breach & Handover: Either party may end the engagement with 15 days written notice (immediate termination applies for fraud, off-ledger client dealing, or data breach). Upon exit, all files, social logins, equipment, and pending deliverables must be handed over completely before final payout release.",
];

const ROLE_TEMPLATES: Record<string, TeamAgreementTemplate> = {
  "krishna-lodhi": {
    memberId: "krishna-lodhi",
    memberName: "Krishna Lodhi",
    memberEmail: "manager@tkwebsolutions.in",
    roleLabel: "Manager — Operations, Leads & Client Success",
    title: "Operations & Client Manager Agreement — Krishna Lodhi",
    payoutNotes:
      "BrandBoost Net Share: 20% of gross after 20% Agency Fund deduction | TapServe Share: 16% operational share after 20% Agency Fund deduction | Settled post client clearance.",
    clauses: [
      "Manage client lead intake, requirement discovery, WhatsApp/email catalogue sharing, and timely proposal/invoice follow-up (always attributed with Prepared By: Krishna Lodhi, Manager).",
      "Assign shoot/edit milestones transparently in the Vault Work Board while respecting Super Admin override & payout approval locks.",
      "Maintain professional communication, zero unapproved discount commitments below published internal rate cards, and zero direct client side-dealing.",
    ],
    terms: [
      "Role Scope (Manager): Krishna Lodhi leads client onboarding, catalogue dispatch, BrandBoost & TapServe coordination, and milestone tracking under Super Admin supervision.",
      ...CORE_GOVERNANCE_RULES,
    ].join("\n\n"),
  },
  "dinesh-suman": {
    memberId: "dinesh-suman",
    memberName: "Dinesh Suman",
    memberEmail: "dinesh@tkwebsolutions.in",
    roleLabel: "Account Manager — Cashbook, Petrol Logs & Payouts",
    title: "Account Manager Financial Governance Agreement — Dinesh Suman",
    payoutNotes:
      "TapServe Share: 16% share after 20% Agency Fund deduction (plus approved fixed salary/allowance entries logged in Payouts).",
    clauses: [
      "Maintain accurate daily entries in Vault Cashbook (inflows/expenses), verify UTR references on custom UPI links, and compute exact 20% Agency Fund reserves before payout preparation.",
      "Audit and record every Bike Petrol & Running KM trip with verified odometer start/end KM readings and linked shoot or errand notes.",
      "Strictly refrain from altering client lead scope, service agreements, or unauthorized payout overrides without Super Admin approval.",
    ],
    terms: [
      "Role Scope (Account Manager): Dinesh Suman oversees TK Web Solutions cashbook accuracy, payment reconciliation, custom UPI QR link verification, salary/payout disbursement tracking, and bike fuel logs.",
      ...CORE_GOVERNANCE_RULES,
    ].join("\n\n"),
  },
  "anirudh-singh": {
    memberId: "anirudh-singh",
    memberName: "Anirudh Singh",
    memberEmail: "studio@tkwebsolutions.in",
    roleLabel: "Media Head — Production, Reels & Direction",
    title: "Media Head Production & Retainer Agreement — Anirudh Singh",
    payoutNotes:
      "BrandBoost Share: 40% of project/retainer gross (after 20% Agency Fund reserve) | TapServe Share: 16% after 20% Agency Fund reserve.",
    clauses: [
      "Lead commercial video shoots, reel scripting, pacing direction, color grading, and timely delivery across New -> Shoot -> Editing -> Review -> Delivered stages.",
      "Coordinate equipment readiness and upload clean final deliverables before client deadline commitments; maintain watermark protection until 50%/100% agency payment clearance.",
      "Uphold studio exclusivity for TK Web Solutions client accounts introduced through BrandBoost or WebCraft.",
    ],
    terms: [
      "Role Scope (Media Head): Anirudh Singh leads creative production, shoot execution, reel direction, and quality assurance for all TK Media / BrandBoost engagements.",
      ...CORE_GOVERNANCE_RULES,
    ].join("\n\n"),
  },
  prince: {
    memberId: "prince",
    memberName: "Prince",
    memberEmail: "prince@tkwebsolutions.in",
    roleLabel: "Media Team — Videography & Reel Editing",
    title: "Media Team Execution & Confidentiality Agreement — Prince",
    payoutNotes:
      "BrandBoost Share: 20% of project/retainer gross (after 20% Agency Fund reserve) | TapServe Share: 16% after 20% Agency Fund reserve.",
    clauses: [
      "Execute assigned shoot schedules, high-retention reel editing, motion graphics, and revisions promptly per Vault Work Board deadlines.",
      "Store raw clips and project exports strictly inside designated studio folders; never share unreleased footage or private client assets externally.",
      "Update live task statuses accurately in Vault Team Board and log official travel KM/petrol trips honestly.",
    ],
    terms: [
      "Role Scope (Media Team): Prince serves as Videographer and Editor supporting commercial BrandBoost shoots, edits, and studio production deliverables.",
      ...CORE_GOVERNANCE_RULES,
    ].join("\n\n"),
  },
  "tarun-singh": {
    memberId: "tarun-singh",
    memberName: "Tarun Singh",
    memberEmail: "founder@tkwebsolutions.in",
    roleLabel: "Founder & Super Admin — Official Governance Record",
    title: "Founder & Super Admin Charter Record — Tarun Singh",
    payoutNotes:
      "WebCraft Share: 80% after 20% Agency Fund reserve | TapServe Share: 16% after 20% Agency Fund reserve | Full proprietorship & final payout approval authority.",
    clauses: [
      "Retains sole proprietorship authority, official signatory rights, Agency Fund custody, and final override control across client agreements, team permissions, and financial settlements.",
      "Certifies internal split integrity (20% Agency Fund reserve on every incoming settlement prior to team payouts).",
      "Maintains secure audit logging across Vault actions, OTP lockouts, and legal PDF dispatches.",
    ],
    terms: [
      "Founder Charter Record: This document serves as the internal governance & signatory record for Tarun Singh, Founder of TK Web Solutions (Bharatpur, Rajasthan).",
      ...CORE_GOVERNANCE_RULES,
    ].join("\n\n"),
  },
};

export function getTeamAgreementTemplate(memberIdOrName: string): TeamAgreementTemplate {
  const key = memberIdOrName.trim().toLowerCase();
  if (ROLE_TEMPLATES[key]) return ROLE_TEMPLATES[key];
  const member = TEAM_ROSTER.find(
    (m) => m.id.toLowerCase() === key || m.name.toLowerCase() === key
  );
  if (member && ROLE_TEMPLATES[member.id]) {
    return ROLE_TEMPLATES[member.id];
  }
  return ROLE_TEMPLATES["krishna-lodhi"];
}

export function getAllTeamAgreementTemplates(): TeamAgreementTemplate[] {
  return TEAM_ROSTER.map((m) => ROLE_TEMPLATES[m.id]).filter(Boolean);
}
