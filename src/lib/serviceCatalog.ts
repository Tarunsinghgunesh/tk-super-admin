export type CatalogVertical = "brandboost" | "webcraft" | "tapserve";

export interface ServiceCatalogItem {
  id: string;
  vertical: CatalogVertical;
  plan_name: string;
  description: string;
  default_unit_price: number;
  categoryGroup?: string;
  coverageNote?: string;
}

export const CUSTOM_PLAN_ID = "__custom__";

export const CATALOG_VERTICAL_LABELS: Record<CatalogVertical, string> = {
  brandboost: "BrandBoost Internal Rate Card (18 Packages)",
  webcraft: "WebCraft Plans",
  tapserve: "TapServe Plans",
};

/**
 * Page 1 Terms from TK Media Internal Rate Card — kept inside Vault/Admin Catalogue & Quotes.
 */
export const BRANDBOOST_CATALOG_TERMS = [
  "Advance: 50% advance required to confirm booking; final watermark-free files delivered after full payment.",
  "Revisions: 1–2 minor revisions included per reel edit.",
  "Add-Ons: Raw mobile clips delivery (₹1,000–₹1,500 extra). Same-day / rush edit charged extra.",
  "Exclusions: Meta / Instagram Ads budget is separate. Outstation travel outside Bharatpur is borne by the client.",
  "Turnaround: 24–48 hours for single reel edits; scheduled calendar for SMM packages.",
  "Account Safety Note (SMM): TK Media is not responsible or liable if a client's social media account is suspended, disabled, or deleted by the platform for any reason; no guarantee is provided.",
] as const;

export const TAPSERVE_CATALOG_TERMS = [
  "Setup Timeline: Digital menu, table QR/NFC standees & KDS/Admin panel live within 3–5 business days.",
  "Advance Policy: 50% booking advance to initiate setup & print standees; balance upon live venue handover.",
  "On-Site Support: 1 complimentary venue setup & staff walkthrough (city confirmation prior to deployment).",
  "Hardware / Extras: Extra NFC table standees, custom 3D interior walkthroughs, and multi-outlet sync quoted per add-on.",
] as const;

/**
 * Centralized INTERNAL Vault Service & Plan Catalog.
 * Includes the 14 BrandBoost internal packages from Page 1 of TK_Media_Tarun_Internal_Rate_Card.
 * Confidential splits are computed ONLY via src/lib/revenueSplit.ts and never sent on client quotes.
 */
export const SERVICE_CATALOG: ServiceCatalogItem[] = [
  // --- 14 Core BrandBoost Packages (Page 1 of TK Media Rate Card) ---
  {
    id: "bb-cinematic-se",
    vertical: "brandboost",
    categoryGroup: "Reel Shooting & Editing",
    plan_name: "Cinematic / Travel / Lifestyle (Shoot + Edit)",
    description: "Edit ₹799 + Shoot ₹800 • Single reel complete production",
    coverageNote: "Turnaround: 24–48 hrs",
    default_unit_price: 1599,
  },
  {
    id: "bb-cinematic-edit",
    vertical: "brandboost",
    categoryGroup: "Reel Editing Only",
    plan_name: "Cinematic / Travel / Lifestyle (Edit Only)",
    description: "High-retention color grade, pacing & sound design edit",
    coverageNote: "Client provides footage",
    default_unit_price: 799,
  },
  {
    id: "bb-promo-se",
    vertical: "brandboost",
    categoryGroup: "Reel Shooting & Editing",
    plan_name: "Podcast / Tech / Promo / Shop (Shoot + Edit)",
    description: "Edit ₹1,499 + Shoot ₹800 • Commercial promo or podcast reel",
    coverageNote: "Turnaround: 24–48 hrs",
    default_unit_price: 2299,
  },
  {
    id: "bb-promo-edit",
    vertical: "brandboost",
    categoryGroup: "Reel Editing Only",
    plan_name: "Podcast / Tech / Promo / Shop (Edit Only)",
    description: "Talking-head captions, b-roll cut & commercial polish",
    coverageNote: "Client provides footage",
    default_unit_price: 1499,
  },
  {
    id: "bb-car-se",
    vertical: "brandboost",
    categoryGroup: "Automotive Reels",
    plan_name: "Car Delivery Video (Shoot + Edit)",
    description: "Showroom or personal vehicle delivery celebration reel (Shoot + Edit)",
    coverageNote: "Turnaround: 24–48 hrs",
    default_unit_price: 3400,
  },
  {
    id: "bb-car-edit",
    vertical: "brandboost",
    categoryGroup: "Automotive Reels",
    plan_name: "Car Delivery Video (Edit Only)",
    description: "Cinematic car delivery reel editing with reveal transition",
    coverageNote: "Client provides footage",
    default_unit_price: 2000,
  },
  {
    id: "bb-wedding-single",
    vertical: "brandboost",
    categoryGroup: "Wedding Reels",
    plan_name: "Wedding — Single Wedding Reel",
    description: "1 Event (3–4 hrs) • Edit ₹1,500 + Shoot ₹1,500",
    coverageNote: "1 Event (3–4 hrs)",
    default_unit_price: 3000,
  },
  {
    id: "bb-wedding-mini",
    vertical: "brandboost",
    categoryGroup: "Wedding Reels",
    plan_name: "Wedding — Mini Pack (2 Reels)",
    description: "1 Event • 2 Edited Reels (Shoot + Edit)",
    coverageNote: "1 Event • 2 Reels",
    default_unit_price: 5500,
  },
  {
    id: "bb-wedding-standard",
    vertical: "brandboost",
    categoryGroup: "Wedding Reels",
    plan_name: "Wedding — Standard Pack (5 Reels)",
    description: "2–3 Events • 5 Edited Reels (Shoot + Edit)",
    coverageNote: "2–3 Events • 5 Reels",
    default_unit_price: 12500,
  },
  {
    id: "bb-birthday-single",
    vertical: "brandboost",
    categoryGroup: "Party Reels",
    plan_name: "Birthday Party — 1 Reel",
    description: "2–3 hrs coverage • Edit ₹1,000 + Shoot ₹1,000",
    coverageNote: "2–3 hrs coverage",
    default_unit_price: 2000,
  },
  {
    id: "bb-birthday-pack",
    vertical: "brandboost",
    categoryGroup: "Party Reels",
    plan_name: "Birthday Party — 2 Reels Pack",
    description: "2–3 hrs coverage • Cake cut, family & dance highlights (Shoot + Edit)",
    coverageNote: "2–3 hrs • 2 Reels",
    default_unit_price: 3500,
  },
  {
    id: "bb-kitty-single",
    vertical: "brandboost",
    categoryGroup: "Party Reels",
    plan_name: "Kitty Party — 1 Reel",
    description: "2 hrs coverage • Edit ₹900 + Shoot ₹900",
    coverageNote: "2 hrs coverage",
    default_unit_price: 1800,
  },
  {
    id: "bb-kitty-pack",
    vertical: "brandboost",
    categoryGroup: "Party Reels",
    plan_name: "Kitty Party — 2 Reels Pack",
    description: "2–3 hrs coverage • Group fun, games & entry reels (Shoot + Edit)",
    coverageNote: "2–3 hrs • 2 Reels",
    default_unit_price: 3000,
  },
  {
    id: "bb-family-single",
    vertical: "brandboost",
    categoryGroup: "Family Function Reels",
    plan_name: "Family Function — 1 Reel",
    description: "2–3 hrs • Anniversary / Mundan / Puja (Edit ₹1,200 + Shoot ₹1,200)",
    coverageNote: "2–3 hrs coverage",
    default_unit_price: 2400,
  },
  {
    id: "bb-family-pack",
    vertical: "brandboost",
    categoryGroup: "Family Function Reels",
    plan_name: "Family Function — 2 Reels Pack",
    description: "3–4 hrs • Full ceremony & family highlights (Shoot + Edit)",
    coverageNote: "3–4 hrs • 2 Reels",
    default_unit_price: 4000,
  },
  {
    id: "bb-smm-basic",
    vertical: "brandboost",
    categoryGroup: "Social Media Management",
    plan_name: "SMM Basic Plan (30 Days / 1 Month)",
    description:
      "5 Reels (Shoot + Edit), 6–7 Static Posts/Carousels, 12–15 Stories, Bio Setup, 1–2 Shoot Visits (50% start / 50% mid-month)",
    coverageNote: "30 Days Fixed Price",
    default_unit_price: 15000,
  },
  {
    id: "bb-smm-pro",
    vertical: "brandboost",
    categoryGroup: "Social Media Management",
    plan_name: "SMM Pro Plan (45 Days / 1.5 Months)",
    description:
      "10 Reels (Shoot + Edit), 12 Static Posts/Carousels, 30–35 Stories, Full Control, DM Replies, 3 Shoot Visits, Growth Report (50% start / 50% Day 20)",
    coverageNote: "45 Days Fixed Price",
    default_unit_price: 25000,
  },
  {
    id: "bb-meta-ads",
    vertical: "brandboost",
    categoryGroup: "Paid Ads Management",
    plan_name: "Meta Ads Setup & Management",
    description: "Facebook & Instagram Ads, Audience Targeting & Lead Funnel Optimization (Ad Spend Separate)",
    default_unit_price: 5000,
  },

  // --- WebCraft Plans ---
  {
    id: "wc-nfc",
    vertical: "webcraft",
    plan_name: "WebCraft Smart Metallic NFC Card",
    description: "Custom Tap Digital Profile + vCard (.vcf) + Laser-Engraved Card",
    default_unit_price: 1999,
  },
  {
    id: "wc-business",
    vertical: "webcraft",
    plan_name: "WebCraft Business Website",
    description: "Mobile-First Business Website + Google Maps + WhatsApp Inquiry + SSL",
    default_unit_price: 9999,
  },
  {
    id: "wc-emitra",
    vertical: "webcraft",
    plan_name: "WebCraft E-Mitra Portal",
    description: "Digital Seva Portal + Document Checklists + Fee Breakdown + Local SEO",
    default_unit_price: 11999,
  },
  {
    id: "wc-school",
    vertical: "webcraft",
    plan_name: "WebCraft School / Coaching Portal",
    description: "Admissions Portal + Courses, Batches, Results & Mandatory Disclosure",
    default_unit_price: 14999,
  },
  {
    id: "wc-android",
    vertical: "webcraft",
    plan_name: "WebCraft Android App (Flutter)",
    description: "Custom Flutter Android Application (APK / Play Store Setup)",
    default_unit_price: 14999,
  },
  {
    id: "wc-ecommerce",
    vertical: "webcraft",
    plan_name: "WebCraft E-Commerce Store",
    description: "Online Product Catalog + Cart + Digital Checkout + Order Notifications",
    default_unit_price: 24999,
  },
  {
    id: "wc-hosting",
    vertical: "webcraft",
    plan_name: "Domain, Hosting & Care Retainer",
    description: "Annual Renewal & Technical Support",
    default_unit_price: 4500,
  },

  // --- TapServe Plans ---
  {
    id: "ts-cafe-start",
    vertical: "tapserve",
    categoryGroup: "Cafe & Restaurant",
    plan_name: "TapServe Cafe Starter",
    description: "QR/NFC Table Ordering + Digital Menu + Kitchen Display System (KDS)",
    coverageNote: "Up to 10 Tables • 1 Outlet",
    default_unit_price: 10999,
  },
  {
    id: "ts-cafe-growth",
    vertical: "tapserve",
    categoryGroup: "Cafe & Restaurant",
    plan_name: "TapServe Cafe Growth",
    description: "Everything in Starter + Repeat Guest CRM, Loyalty & Google Review Booster",
    coverageNote: "Up to 20 Tables • Reviews Flow",
    default_unit_price: 11999,
  },
  {
    id: "ts-hotel-starter",
    vertical: "tapserve",
    categoryGroup: "Hotel & Resort",
    plan_name: "TapServe Hotel Starter (10 Tables + 5 Rooms)",
    description: "Food Order + Room Booking + Reception Panel + Owner Panel",
    coverageNote: "Dining + Rooms Sync",
    default_unit_price: 7599,
  },
  {
    id: "ts-hotel-growth",
    vertical: "tapserve",
    categoryGroup: "Hotel & Resort",
    plan_name: "TapServe Hotel Growth (15 Tables + 10 Rooms)",
    description: "Full Ordering + Repeat Guest CRM + Loyalty + Analytics & Google Review Booster",
    coverageNote: "Full Property Suite",
    default_unit_price: 11999,
  },
  {
    id: "ts-standees",
    vertical: "tapserve",
    categoryGroup: "NFC / QR Hardware",
    plan_name: "TapServe NFC / QR Standees Kit",
    description: "Branded Table/Room Standee Design & Print Setup",
    coverageNote: "Pack of 10 Table Standees",
    default_unit_price: 2500,
  },
  {
    id: "ts-custom",
    vertical: "tapserve",
    categoryGroup: "Enterprise / Multi-Outlet",
    plan_name: "TapServe Custom Property Setup",
    description: "Custom rooms/tables, multi-outlet KDS routing & bespoke integrations",
    coverageNote: "Add-on priced per venue",
    default_unit_price: 19999,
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
