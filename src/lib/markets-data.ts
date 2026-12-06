// Generated from the January lead pipeline market list (project files lead-pipeline/markets.csv). Edit there, not here.
export type MarketRegion = { id: string; label: string; tier: 1 | 2 | 3 | 4; drive: string; towns: string[] };
export const MARKET_REGIONS: MarketRegion[] = [
 {
  "id": "clt-north",
  "label": "Charlotte ring: north (Lake Norman / Cabarrus / Rowan)",
  "tier": 1,
  "drive": "under 1 hr",
  "towns": [
   "Huntersville, NC",
   "Cornelius, NC",
   "Davidson, NC",
   "Mooresville, NC",
   "Statesville, NC",
   "Troutman, NC",
   "Concord, NC",
   "Kannapolis, NC",
   "Harrisburg, NC",
   "Salisbury, NC",
   "China Grove, NC",
   "Albemarle, NC",
   "Locust, NC"
  ]
 },
 {
  "id": "clt-west",
  "label": "Charlotte ring: west (Gaston / Lincoln / Cleveland)",
  "tier": 1,
  "drive": "under 1 hr",
  "towns": [
   "Gastonia, NC",
   "Belmont, NC",
   "Mount Holly, NC",
   "Dallas, NC",
   "Cherryville, NC",
   "Kings Mountain, NC",
   "Shelby, NC",
   "Lincolnton, NC",
   "Denver, NC",
   "Stanley, NC",
   "Bessemer City, NC"
  ]
 },
 {
  "id": "clt-east",
  "label": "Charlotte ring: east/south (Union / Anson / Stanly)",
  "tier": 1,
  "drive": "under 1 hr",
  "towns": [
   "Monroe, NC",
   "Indian Trail, NC",
   "Matthews, NC",
   "Mint Hill, NC",
   "Stallings, NC",
   "Waxhaw, NC",
   "Wingate, NC",
   "Marshville, NC",
   "Wadesboro, NC",
   "Oakboro, NC"
  ]
 },
 {
  "id": "clt-sc",
  "label": "Charlotte ring: South Carolina side",
  "tier": 1,
  "drive": "under 1 hr",
  "towns": [
   "Rock Hill, SC",
   "Fort Mill, SC",
   "Tega Cay, SC",
   "Indian Land, SC",
   "Lancaster, SC",
   "York, SC",
   "Clover, SC",
   "Chester, SC",
   "Gaffney, SC",
   "Lake Wylie, SC"
  ]
 },
 {
  "id": "nc-foothills",
  "label": "NC foothills / Unifour",
  "tier": 2,
  "drive": "1-2 hr",
  "towns": [
   "Hickory, NC",
   "Newton, NC",
   "Conover, NC",
   "Morganton, NC",
   "Lenoir, NC",
   "Marion, NC",
   "Forest City, NC",
   "Rutherfordton, NC",
   "Taylorsville, NC",
   "Wilkesboro, NC"
  ]
 },
 {
  "id": "nc-triad",
  "label": "NC Triad suburbs",
  "tier": 2,
  "drive": "1-2 hr",
  "towns": [
   "Kernersville, NC",
   "Clemmons, NC",
   "Lexington, NC",
   "Thomasville, NC",
   "Asheboro, NC",
   "Burlington, NC",
   "Mebane, NC",
   "Reidsville, NC",
   "Mount Airy, NC",
   "King, NC",
   "Archdale, NC",
   "Eden, NC"
  ]
 },
 {
  "id": "nc-mountains",
  "label": "NC mountains",
  "tier": 2,
  "drive": "2-3 hr",
  "towns": [
   "Hendersonville, NC",
   "Waynesville, NC",
   "Brevard, NC",
   "Black Mountain, NC",
   "Weaverville, NC",
   "Boone, NC",
   "Sylva, NC",
   "Franklin, NC",
   "Fletcher, NC",
   "Mills River, NC"
  ]
 },
 {
  "id": "nc-triangle",
  "label": "NC Triangle suburbs and small towns",
  "tier": 2,
  "drive": "2-3 hr",
  "towns": [
   "Garner, NC",
   "Clayton, NC",
   "Smithfield, NC",
   "Fuquay-Varina, NC",
   "Holly Springs, NC",
   "Wake Forest, NC",
   "Knightdale, NC",
   "Zebulon, NC",
   "Sanford, NC",
   "Siler City, NC",
   "Henderson, NC",
   "Oxford, NC",
   "Louisburg, NC",
   "Benson, NC"
  ]
 },
 {
  "id": "nc-east",
  "label": "Eastern NC",
  "tier": 2,
  "drive": "3-4 hr",
  "towns": [
   "Fayetteville, NC",
   "Lumberton, NC",
   "Laurinburg, NC",
   "Rockingham, NC",
   "Southern Pines, NC",
   "Goldsboro, NC",
   "Wilson, NC",
   "Rocky Mount, NC",
   "Greenville, NC",
   "Kinston, NC",
   "New Bern, NC",
   "Jacksonville, NC",
   "Leland, NC",
   "Hampstead, NC",
   "Whiteville, NC",
   "Elizabeth City, NC"
  ]
 },
 {
  "id": "sc-upstate",
  "label": "SC Upstate",
  "tier": 2,
  "drive": "1-2 hr",
  "towns": [
   "Spartanburg, SC",
   "Greer, SC",
   "Boiling Springs, SC",
   "Duncan, SC",
   "Simpsonville, SC",
   "Mauldin, SC",
   "Easley, SC",
   "Anderson, SC",
   "Seneca, SC",
   "Union, SC",
   "Laurens, SC",
   "Clinton, SC"
  ]
 },
 {
  "id": "sc-midlands",
  "label": "SC Midlands",
  "tier": 2,
  "drive": "1-2 hr",
  "towns": [
   "Lexington, SC",
   "Irmo, SC",
   "Chapin, SC",
   "Camden, SC",
   "Sumter, SC",
   "Orangeburg, SC",
   "Newberry, SC",
   "Winnsboro, SC",
   "Batesburg-Leesville, SC",
   "Elgin, SC"
  ]
 },
 {
  "id": "sc-pee-dee-coast",
  "label": "SC Pee Dee and coast",
  "tier": 2,
  "drive": "2-4 hr",
  "towns": [
   "Florence, SC",
   "Darlington, SC",
   "Hartsville, SC",
   "Cheraw, SC",
   "Conway, SC",
   "Myrtle Beach, SC",
   "Summerville, SC",
   "Goose Creek, SC",
   "Moncks Corner, SC",
   "Beaufort, SC",
   "Bluffton, SC",
   "Aiken, SC",
   "North Augusta, SC"
  ]
 },
 {
  "id": "ga-north",
  "label": "North Georgia suburbs and towns",
  "tier": 3,
  "drive": "3-4 hr",
  "towns": [
   "Gainesville, GA",
   "Cumming, GA",
   "Canton, GA",
   "Cartersville, GA",
   "Dahlonega, GA",
   "Jefferson, GA",
   "Commerce, GA",
   "Winder, GA",
   "Monroe, GA",
   "Covington, GA",
   "Calhoun, GA",
   "Dalton, GA"
  ]
 },
 {
  "id": "ga-middle-south",
  "label": "Middle and coastal Georgia",
  "tier": 3,
  "drive": "4+ hr",
  "towns": [
   "Athens, GA",
   "Evans, GA",
   "Grovetown, GA",
   "Macon, GA",
   "Warner Robins, GA",
   "Milledgeville, GA",
   "Statesboro, GA",
   "Pooler, GA",
   "Richmond Hill, GA",
   "Brunswick, GA",
   "Valdosta, GA",
   "Newnan, GA"
  ]
 },
 {
  "id": "va-south",
  "label": "Southside and southwest Virginia",
  "tier": 3,
  "drive": "2-3 hr",
  "towns": [
   "Danville, VA",
   "Martinsville, VA",
   "South Boston, VA",
   "Roanoke, VA",
   "Salem, VA",
   "Lynchburg, VA",
   "Bedford, VA",
   "Christiansburg, VA",
   "Radford, VA",
   "Wytheville, VA",
   "Abingdon, VA"
  ]
 },
 {
  "id": "va-central-east",
  "label": "Central and eastern Virginia",
  "tier": 3,
  "drive": "4+ hr",
  "towns": [
   "Mechanicsville, VA",
   "Chester, VA",
   "Midlothian, VA",
   "Petersburg, VA",
   "Colonial Heights, VA",
   "Fredericksburg, VA",
   "Culpeper, VA",
   "Charlottesville, VA",
   "Harrisonburg, VA",
   "Waynesboro, VA",
   "Suffolk, VA",
   "Chesapeake, VA"
  ]
 },
 {
  "id": "tn-east",
  "label": "East Tennessee",
  "tier": 3,
  "drive": "3-4 hr",
  "towns": [
   "Johnson City, TN",
   "Kingsport, TN",
   "Bristol, TN",
   "Elizabethton, TN",
   "Greeneville, TN",
   "Morristown, TN",
   "Sevierville, TN",
   "Maryville, TN",
   "Oak Ridge, TN",
   "Lenoir City, TN",
   "Cleveland, TN",
   "Athens, TN"
  ]
 },
 {
  "id": "fl-north-central",
  "label": "North and central Florida",
  "tier": 3,
  "drive": "5+ hr",
  "towns": [
   "Ocala, FL",
   "Gainesville, FL",
   "Lake City, FL",
   "Palm Coast, FL",
   "DeLand, FL",
   "Sanford, FL",
   "Leesburg, FL",
   "Lakeland, FL",
   "Winter Haven, FL",
   "Port St. Lucie, FL",
   "St. Augustine, FL",
   "Brooksville, FL"
  ]
 },
 {
  "id": "wv-oh-pa",
  "label": "West Virginia, Ohio, Pennsylvania small cities",
  "tier": 4,
  "drive": "5+ hr",
  "towns": [
   "Beckley, WV",
   "Bluefield, WV",
   "Charleston, WV",
   "Morgantown, WV",
   "Parkersburg, WV",
   "Athens, OH",
   "Zanesville, OH",
   "Chillicothe, OH",
   "Mansfield, OH",
   "Altoona, PA",
   "State College, PA",
   "Chambersburg, PA",
   "York, PA",
   "Lancaster, PA"
  ]
 },
 {
  "id": "ky-mi-in",
  "label": "Eastern Kentucky, Michigan, Indiana",
  "tier": 4,
  "drive": "5+ hr",
  "towns": [
   "Pikeville, KY",
   "Hazard, KY",
   "Richmond, KY",
   "Somerset, KY",
   "Lansing, MI",
   "Jackson, MI",
   "Kalamazoo, MI",
   "Saginaw, MI",
   "Muncie, IN",
   "Kokomo, IN",
   "Columbus, IN",
   "Richmond, IN"
  ]
 },
 {
  "id": "northeast",
  "label": "Mid-Atlantic and New England small cities",
  "tier": 4,
  "drive": "6+ hr",
  "towns": [
   "Hagerstown, MD",
   "Salisbury, MD",
   "Dover, DE",
   "Vineland, NJ",
   "Toms River, NJ",
   "Binghamton, NY",
   "Utica, NY",
   "Kingston, NY",
   "Torrington, CT",
   "Worcester, MA",
   "Manchester, NH",
   "Bangor, ME",
   "Rutland, VT"
  ]
 }
];
export const TRADE_GROUPS: Record<"A" | "B" | "C", string[]> = {
 "A": [
  "roofer",
  "plumber",
  "HVAC contractor",
  "electrician",
  "pressure washing service",
  "tree service"
 ],
 "B": [
  "painter",
  "fence contractor",
  "concrete contractor",
  "landscaper",
  "handyman",
  "gutter contractor"
 ],
 "C": [
  "garage door repair",
  "drywall contractor",
  "masonry contractor",
  "septic service"
 ]
};
