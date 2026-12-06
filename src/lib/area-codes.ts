/** Area codes for each Eastern-time state (overlays included, as of late 2026). Used to spot out-of-area lead-gen call centers. */
export const AREA_CODES: Record<string, string[]> = {
  NC: ["252", "336", "472", "704", "743", "828", "910", "919", "980", "984"],
  SC: ["803", "821", "839", "843", "854", "864"],
  GA: ["229", "404", "470", "478", "678", "706", "762", "770", "912", "943"],
  VA: ["276", "434", "540", "571", "686", "703", "757", "804", "826", "948"],
  TN: ["423", "615", "629", "729", "731", "865", "901", "931"],
  FL: ["239", "305", "321", "324", "352", "386", "407", "448", "561", "645", "656", "689", "727", "728", "754", "772", "786", "813", "850", "863", "904", "941", "954"],
  WV: ["304", "681"],
  OH: ["216", "220", "234", "283", "326", "330", "380", "419", "436", "440", "513", "567", "614", "740", "937"],
  PA: ["215", "223", "267", "272", "412", "445", "484", "570", "582", "610", "717", "724", "814", "835", "878"],
  KY: ["270", "364", "502", "606", "859"],
  MI: ["231", "248", "269", "313", "517", "586", "616", "679", "734", "810", "906", "947", "989"],
  IN: ["219", "260", "317", "463", "574", "765", "812", "930"],
  MD: ["227", "240", "301", "410", "443", "667"],
  DE: ["302"],
  DC: ["202", "771"],
  NJ: ["201", "551", "609", "640", "732", "848", "856", "862", "908", "973"],
  NY: ["212", "315", "329", "332", "347", "363", "516", "518", "585", "607", "624", "631", "646", "680", "716", "718", "838", "845", "914", "917", "929", "934"],
  CT: ["203", "475", "860", "959"],
  MA: ["339", "351", "413", "508", "617", "774", "781", "857", "978"],
  RI: ["401"],
  NH: ["603"],
  VT: ["802"],
  ME: ["207"],
};

export const STATE_NAMES: Record<string, string> = {
  "north carolina": "NC", "south carolina": "SC", georgia: "GA", virginia: "VA", tennessee: "TN", florida: "FL",
  "west virginia": "WV", ohio: "OH", pennsylvania: "PA", kentucky: "KY", michigan: "MI", indiana: "IN", maryland: "MD",
  delaware: "DE", "district of columbia": "DC", "new jersey": "NJ", "new york": "NY", connecticut: "CT",
  massachusetts: "MA", "rhode island": "RI", "new hampshire": "NH", vermont: "VT", maine: "ME",
};

/** Toll-free prefixes. A trades listing with one of these is almost always a national lead-gen service. */
export const TOLL_FREE = ["800", "833", "844", "855", "866", "877", "888"];

/** Turns "North Carolina" or "nc" into "NC". */
export function stateCode(s: string | null | undefined) {
  const t = (s ?? "").trim();
  return STATE_NAMES[t.toLowerCase()] ?? t.toUpperCase();
}

/** True when the area code belongs to one of the given states. Unknown states pass, so we never drop what we can't judge. */
export function isLocalAreaCode(phoneKey10: string, states: string[]) {
  const known = states.filter((s) => AREA_CODES[s]);
  if (!known.length) return true;
  const ac = phoneKey10.slice(0, 3);
  return known.some((s) => AREA_CODES[s].includes(ac));
}
