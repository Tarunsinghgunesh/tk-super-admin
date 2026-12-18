export type CatalogVertical = "brandboost" | "webcraft" | "tapserve";

export interface ServiceCatalogItem {
  id: string;
  vertical: CatalogVertical;
  plan_name: string;
  description: string;
  default_unit_price: number;
}

export const CUSTOM_PLAN_ID = "__custom__";

export const CATALOG_VERTICAL_LABELS: Record<CatalogVertical, string> = {
  brandboost: "BrandBoost Plans",
  webcraft: "WebCraft Plans",
  tapserve: "TapServe Plans",
};

/**
 * Centralized TK Web Solutions (tkwebsolutions.in) Service & Plan Catalog.
 * Update default pricing or wording here once to apply across all client & billing modals.
 */
export const SERVICE_CATALOG: ServiceCatalogItem[] = [
  // --- BrandBoost Plans ---
  {
    id: "bb-starter",
    vertical: "brandboost",
    plan_name: "BrandBoost Starter",
    description: "8 Reels / Social Media Management & Posting",
    default_unit_price: 12000,
  },
  {
    id: "bb-growth",
    vertical: "brandboost",
    plan_name: "BrandBoost Growth / Popular",
    description: "12 Reels + Graphics + Content Calendar & Page Management",
    default_unit_price: 22000,
  },
  {
    id: "bb-scale",
    vertical: "brandboost",
    plan_name: "BrandBoost Scale / Custom",
    description: "Full-stack Content, Shoots, Edits & Growth Strategy",
    default_unit_price: 35000,
  },
  {
    id: "bb-meta-ads",
    vertical: "brandboost",
    plan_name: "Meta Ads Setup & Management",
    description:
      "Facebook & Instagram Ads, Audience Targeting, Lead Funnel Optimization & Weekly Reporting",
    default_unit_price: 3500,
  },
  {
    id: "bb-google-ads",
    vertical: "brandboost",
    plan_name: "Google Ads Management",
    description: "Search/Display Setup, Keyword Bidding & Conversion Tracking",
    default_unit_price: 5000,
  },

  // --- WebCraft Plans ---
  {
    id: "wc-starter",
    vertical: "webcraft",
    plan_name: "WebCraft Starter Website",
    description: "Responsive Business Website + Basic SEO + WhatsApp/Contact Integration",
    default_unit_price: 12000,
  },
  {
    id: "wc-growth",
    vertical: "webcraft",
    plan_name: "WebCraft Growth Website",
    description:
      "Multi-page Custom Website / Portfolio + Admin / Lead Form + SEO/AEO Setup",
    default_unit_price: 25000,
  },
  {
    id: "wc-ecommerce",
    vertical: "webcraft",
    plan_name: "WebCraft E-Commerce / Custom App",
    description:
      "Full-Stack Web App / Store + Payment Gateway + Database & Dashboard",
    default_unit_price: 45000,
  },
  {
    id: "wc-hosting",
    vertical: "webcraft",
    plan_name: "Domain, Hosting & Maintenance",
    description: "Annual Renewal & Technical Support",
    default_unit_price: 4500,
  },

  // --- TapServe Plans ---
  {
    id: "ts-cafe",
    vertical: "tapserve",
    plan_name: "TapServe Cafe / Restaurant Plan",
    description: "QR/NFC Table Ordering + Digital Menu + Kitchen Display System",
    default_unit_price: 3500,
  },
  {
    id: "ts-hotel",
    vertical: "tapserve",
    plan_name: "TapServe Hotel / Resort Plan",
    description: "Room & Table Ordering + Concierge Requests + Running Folio & KDS",
    default_unit_price: 7500,
  },
  {
    id: "ts-standees",
    vertical: "tapserve",
    plan_name: "TapServe NFC / QR Standees Setup",
    description: "Branded Table/Room Standee Design & Printing Setup",
    default_unit_price: 2500,
  },
];

export function getCatalogPresetById(id: string): ServiceCatalogItem | undefined {
  return SERVICE_CATALOG.find((item) => item.id === id);
}

export function findCatalogIdByPlanName(planName: string): string {
  const clean = planName.trim().toLowerCase();
  if (!clean) return CUSTOM_PLAN_ID;
  const match = SERVICE_CATALOG.find((item) => item.plan_name.toLowerCase() === clean);
  return match ? match.id : CUSTOM_PLAN_ID;
}
