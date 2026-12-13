export const SUPABASE_URL = "https://eabqmcvmpkbpyhhpbcij.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_eMFlz3qpUf_iNsjZHQqNvQ_ZeV82Bea";

export const BLANK_FORM_URL = "/assets/forms/or-business-registry-resale-cert_800-002.pdf";

// Keep in sync with the seed row in supabase/migrations/20261130183000_milton_station_admin.sql.
export const BUSINESS_DEFAULTS = {
  purchaser_name: "Milton Station LLC",
  registry_number: "265247396",
  address: "85462 Hwy 11, Milton-Freewater, OR 97862",
  phone: "(541) 809-1630",
  only_oregon_location: true,
  property_sold:
    "General merchandise for resale, including consumer electronics, home goods, apparel, tools, and other tangible goods purchased from liquidation, overstock, and similar suppliers.",
  default_goods_description:
    "Tangible personal property purchased for resale in the ordinary course of business, including consumer electronics, home goods, apparel, tools, and other general merchandise obtained from B-Stock, overstock, and liquidation suppliers.",
};

export const BLANKET_GOODS =
  "All tangible personal property purchased from this seller for resale in the ordinary course of business. The purchaser will resell the items in the form of tangible personal property and will not use them other than for demonstration and display while holding them for sale.";

// The sentence printed on Oregon DOR Form 150-800-002 (Rev. 03-17). The PDF
// text layer misspells “certificate”; the printed glyphs read as below.
export const CERTIFICATION =
  "I hereby certify that, in the regular course of my business operations, I will resell the item(s) listed in Part B above, which I am purchasing under this resale certificate in the form of tangible personal property. I will resell the item(s), not making any use of the item(s) other than demonstration and display while holding the item(s) for sale in the regular course of my business. I understand that if I use the item(s) purchased under this certificate in any manner other than as described, I may owe use tax based on each item’s purchase price or as otherwise provided by law.";

export function todayInOregon() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function formatUsDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!match) return "";
  return `${match[2]}/${match[3]}/${match[1]}`;
}

export const BUSINESS_TIME_ZONE = "America/Los_Angeles";

export function formatWhen(iso) {
  const date = new Date(iso || "");
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatLongDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
