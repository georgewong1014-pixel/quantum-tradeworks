/* ==========================================================================
   PROPERTY — Quantum Property Deal Check
   A property turned into an investor-grade financial model: true acquisition
   cost, financing, rent, vacancy, maintenance, cash flow, yield, exit costs
   and a like-for-like comparison against equities.
   All project data is synthetic sample data, and nothing here is a valuation
   in the regulated sense — that requires a registered valuer.
   ========================================================================== */

/* Sample projects. Sarawak first, matching the stated pilot geography. */
/* Each carries the city it belongs to, because the selector used to offer all
   four regardless of where the reader said the property was: choosing Sibu
   still listed two Kuching projects, one in Miri and one in Kuala Lumpur, and
   nothing in Sibu at all. A comparable from another city is not a weak
   comparable, it is a different market. */
const PROJECTS = [
  { id:'p1', city:'kuching', name:'Riveria Park Residences', area:'Kuching, Sarawak', type:'Condominium', tenure:'Leasehold',
    psfLo:480, psfMid:545, psfHi:610, rentLo:1500, rentMid:1850, rentHi:2200, sqft:1050,
    txns:[['Q4 2025', 552, 3], ['Q3 2025', 541, 5], ['Q2 2025', 536, 4], ['Q1 2025', 528, 6], ['Q4 2024', 519, 4]],
    vacancyPct:9, maintPsf:0.28 },
  { id:'p2', city:'kuching', name:'Tabuan Heights Terraces', area:'Kuching, Sarawak', type:'2-storey terrace', tenure:'Freehold',
    psfLo:330, psfMid:372, psfHi:415, rentLo:1400, rentMid:1700, rentHi:2000, sqft:1600,
    txns:[['Q4 2025', 378, 7], ['Q3 2025', 371, 9], ['Q2 2025', 366, 6], ['Q1 2025', 359, 8], ['Q4 2024', 351, 5]],
    vacancyPct:6, maintPsf:0.12 },
  { id:'p3', city:'miri', name:'Miri Waterfront Suites', area:'Miri, Sarawak', type:'Serviced apartment', tenure:'Leasehold',
    psfLo:410, psfMid:462, psfHi:520, rentLo:1250, rentMid:1550, rentHi:1900, sqft:900,
    txns:[['Q4 2025', 458, 2], ['Q3 2025', 466, 3], ['Q2 2025', 471, 2], ['Q1 2025', 469, 4], ['Q4 2024', 474, 3]],
    vacancyPct:14, maintPsf:0.31 },
  { id:'p4', city:'outside', name:'Mont Kiara Vista', area:'Kuala Lumpur', type:'Condominium', tenure:'Freehold',
    psfLo:780, psfMid:880, psfHi:990, rentLo:3200, rentMid:3900, rentHi:4600, sqft:1200,
    txns:[['Q4 2025', 889, 11], ['Q3 2025', 878, 14], ['Q2 2025', 871, 9], ['Q1 2025', 866, 12], ['Q4 2024', 858, 10]],
    vacancyPct:11, maintPsf:0.42 },
];

/* Sibu, Bintulu and the smaller centres have no sample project, and one is not
   invented to fill the gap. Every city therefore also offers a custom entry,
   which attaches no comparable at all: the reader supplies the price and the
   rent, and the tool says plainly that it holds no transacted evidence for that
   city rather than lending them a Kuching median.

   The district and property type are separate controls immediately above, so a
   per-area entry here would be a third copy of the same state. */
const customProjectId = (cityId) => `custom-${cityId}`;
const isCustomProject = (id) => String(id || '').startsWith('custom-');

function projectsForCity(cityId) {
  return PROJECTS.filter(p => p.city === cityId);
}

/* Resolves whatever is selected into something dealModel can price. A custom
   entry carries no psf, no rent band and no transaction record — those fields
   are absent rather than zero, so nothing downstream can read them as an
   observation of a quiet market. */
function activeProject(d) {
  if (isCustomProject(d.projectId)) {
    const city = SARAWAK_CITIES.find(c => c.id === d.city) || SARAWAK_CITIES[0];
    return { id:d.projectId, city:city.id, custom:true,
             name:`Custom property — ${city.name}`, area:city.name,
             type:d.propertyType || 'Property', tenure:null,
             sqft:d.sqft, vacancyPct:d.vacancyPct, maintPsf:null,
             psfLo:null, psfMid:null, psfHi:null,
             rentLo:null, rentMid:null, rentHi:null, txns:[] };
  }
  return PROJECTS.find(p => p.id === d.projectId)
      || projectsForCity(d.city)[0]
      || { id:customProjectId(d.city), custom:true, city:d.city,
           name:'Custom property', area:'', type:d.propertyType || 'Property',
           sqft:d.sqft, vacancyPct:d.vacancyPct, maintPsf:null,
           psfLo:null, psfMid:null, psfHi:null, rentLo:null, rentMid:null, rentHi:null, txns:[] };
}

/* ==========================================================================
   SARAWAK GEOGRAPHY

   Location is asked first because in Sarawak it decides more than price does.
   Title class, transfer restriction, flood exposure and who the tenants are
   all follow from where the property is, and a calculator that starts at
   "purchase price" has already skipped the questions that matter most.
   ========================================================================== */
/* Each city carries its own areas and its own demand and risk prompts. All
   four used to lead into the same generic calculator, so choosing Sibu and
   choosing Miri produced an identical experience — which is wrong in the way
   that matters most here, because what moves rent in an oil town and what
   moves it in a river town are not the same forces.

   The factors are prompts, not assumptions. Nothing here adjusts a number on
   the user's behalf; they are the questions a local buyer would ask and an
   out-of-state model would miss. */
/* EVERY DIVISION, NOT FOUR TOWNS AND A SHRUG.
   ---------------------------------------------------------------------------
   This list held Kuching, Sibu, Miri, Bintulu and one entry called "Other
   Sarawak" whose districts were seven whole towns — Sri Aman, Kapit, Limbang,
   Mukah, Betong, Sarikei and "Elsewhere". A landowner in Mukah was being asked
   to file their property under Elsewhere, and every figure they recorded landed
   in a bucket shared with four other divisions, which makes a median of it
   meaningless.

   So the twelve administrative divisions are all here. That structure is public
   administrative fact, not market data: divisions and their districts are
   gazetted, and nothing about a town appearing in this list says a property
   market exists there.

   TWO KINDS OF `districts`, AND THE DIFFERENCE IS STATED.

   Kuching, Sibu, Miri and Bintulu carry NEIGHBOURHOOD names, because that is
   the granularity at which their property is actually discussed and it is what
   was already recorded against them. The rest carry the division's
   ADMINISTRATIVE DISTRICTS, because inventing neighbourhood names for towns
   whose streets this tool has never seen would be fabricating the one thing it
   promises not to. `localityKind` says which a given list is, and the recorder
   lets a reader add a locality of their own either way — a register has to be
   able to hold a place the list does not.

   `other-swk` stays, deprecated. Records already filed under it must keep
   resolving; nothing new should be filed there. */
const SARAWAK_CITIES = [
  { id:'kuching', name:'Kuching', division:'Kuching', localityKind:'neighbourhood',
    districts:['City centre','Tabuan','Stutong','Batu Kawa','Matang','Petra Jaya','Samarahan','Kota Samarahan'],
    /* Kota Samarahan is listed here as Kuching's university and commuter
       belt, but it is a Samarahan Division town, and NAPIC files it there;
       its division figures were being read as Kuching's. "Samarahan" here is
       the expressway corridor, which geocodes inside Kuching Division — the
       benchmark panel says the name is ambiguous rather than choosing. */
    localityDivision:{ 'Kota Samarahan':'Samarahan' },
    ambiguousLocality:{ 'Samarahan':'“Samarahan” here is the Kuching–Samarahan expressway corridor, which lies in the Kuching Division. Kota Samarahan itself is in the Samarahan Division — choose it, or the Kota Samarahan town, for that division’s figures.' },
    factors:['Government employment','University demand','Medical and professional employment',
             'New suburban supply','Traffic and parking'] },
  { id:'bau', name:'Bau', division:'Kuching', localityKind:'district',
    districts:['Bau town','Krokong','Jagoi','Tondong','Buso'],
    factors:['Commuter distance to Kuching','Former mining ground','Limestone terrain','Thin transaction record'] },
  { id:'lundu', name:'Lundu', division:'Kuching', localityKind:'district',
    districts:['Lundu town','Sematan','Gunung Gading','Biawak'],
    factors:['Coastal frontage','Tourism seasonality','Distance from Kuching','Thin transaction record'] },

  { id:'kota-samarahan', name:'Kota Samarahan', division:'Samarahan', localityKind:'district',
    districts:['Samarahan town','Muara Tuang','Asajaya','Simunjan','Sebuyau'],
    factors:['University and teaching-hospital employment','Student rental demand',
             'Kuching commuter overflow','New suburban supply'] },

  { id:'serian', name:'Serian', division:'Serian', localityKind:'district',
    districts:['Serian town','Tebedu','Balai Ringin','Tarat'],
    factors:['Trunk-road position','Agricultural employment','Border trade at Tebedu','Thin transaction record'] },

  { id:'sri-aman', name:'Sri Aman', division:'Sri Aman', localityKind:'district',
    districts:['Sri Aman town','Lubok Antu','Engkilili','Pantu'],
    factors:['Batang Lupar tidal bore','Administrative employment','Thin transaction record','Financing availability'] },

  { id:'betong', name:'Betong', division:'Betong', localityKind:'district',
    districts:['Betong town','Saratok','Pusa','Kabong','Debak','Spaoh'],
    factors:['Coastal and riverine exposure','Agricultural employment','Thin transaction record'] },

  { id:'sarikei', name:'Sarikei', division:'Sarikei', localityKind:'district',
    districts:['Sarikei town','Meradong (Bintangor)','Julau','Pakan','Repok'],
    factors:['Rajang delta position','Agricultural processing','Shophouse liquidity','Thin transaction record'] },

  { id:'sibu', name:'Sibu', division:'Sibu', localityKind:'neighbourhood',
    districts:['Town centre','Rejang Park','Ulu Sungai Merah','Jalan Salim','Jalan Teku','Permai','Lanang','Sibujaya'],
    factors:['Flood history','River and drainage exposure','Shophouse liquidity','Population growth',
             'Local family rental demand','Lower transaction liquidity'] },
  { id:'kanowit', name:'Kanowit', division:'Sibu', localityKind:'district',
    districts:['Kanowit town','Ngemah','Machan'],
    factors:['River access','Timber and agriculture','Very thin transaction record'] },

  { id:'mukah', name:'Mukah', division:'Mukah', localityKind:'district',
    districts:['Mukah town','Dalat','Daro','Matu','Igan','Tanjung Manis','Balingian'],
    factors:['Deep peat ground conditions','Coastal exposure','Administrative-centre construction',
             'Tanjung Manis port activity','Thin transaction record'] },

  { id:'bintulu', name:'Bintulu', division:'Bintulu', localityKind:'neighbourhood',
    districts:['Town centre','Tanjung Batu','Kidurong','Samalaju','Jepak','Kemena','Parkcity','Sibiew'],
    factors:['LNG and industrial employment','Samalaju activity','Project-completion vacancy',
             'Contractor housing','Heavy-industry concentration'] },
  { id:'tatau', name:'Tatau', division:'Bintulu', localityKind:'district',
    districts:['Tatau town','Sebauh','Kuala Tatau'],
    factors:['Plantation employment','Bintulu commuter distance','Very thin transaction record'] },

  { id:'miri', name:'Miri', division:'Miri', localityKind:'neighbourhood',
    districts:['City centre','Marina','Pujut','Lutong','Permyjaya','Senadin','Tudan','Taman Tunku'],
    factors:['Oil and gas employment','Curtin student demand','Brunei-related activity','Rotation staff',
             'Industry-cycle vacancy'] },
  { id:'marudi', name:'Marudi', division:'Miri', localityKind:'district',
    districts:['Marudi town','Beluru','Bekenu','Niah','Sibuti'],
    factors:['Baram river access','Agricultural employment','Road connection to Miri','Very thin transaction record'] },

  { id:'limbang', name:'Limbang', division:'Limbang', localityKind:'district',
    districts:['Limbang town','Nanga Medamit','Batu Danau'],
    factors:['Brunei border trade','Two-border road access','Cross-border wage exposure','Thin transaction record'] },
  { id:'lawas', name:'Lawas', division:'Limbang', localityKind:'district',
    districts:['Lawas town','Trusan','Sundar','Merapok'],
    factors:['Sabah and Brunei border position','Coastal exposure','Very thin transaction record'] },

  { id:'kapit', name:'Kapit', division:'Kapit', localityKind:'district',
    districts:['Kapit town','Song','Belaga','Bukit Mabong','Nanga Merit'],
    factors:['River-only access for part of the year','Timber employment','Bakun catchment',
             'Financing availability','Very thin transaction record'] },

  /* DEPRECATED, KEPT SO OLD RECORDS RESOLVE. Anything filed here predates the
     division list above and should be refiled against a town. */
  { id:'other-swk', name:'Elsewhere in Sarawak (unfiled)', division:'—', localityKind:'legacy', deprecated:true,
    districts:['Sri Aman','Kapit','Limbang','Mukah','Betong','Sarikei','Elsewhere in Sarawak'],
    factors:['Thin transaction record','Financing availability','Local employment base'] },

  { id:'outside', name:'Outside Sarawak', division:'—', localityKind:'legacy',
    districts:['Peninsular Malaysia','Sabah','Labuan'],
    factors:['The Sarawak Land Code does not apply outside Sarawak — title questions here follow the National Land Code'] },
];
/* Towns grouped by division, for a picker that would otherwise be twenty flat
   entries. Derived, so adding a town above needs no second edit here. */
const SARAWAK_DIVISIONS = SARAWAK_CITIES.reduce((m, c) => {
  if (c.division && c.division !== '—') (m[c.division] = m[c.division] || []).push(c);
  return m;
}, {});

/* Sarawak land is classified under its own Land Code, not the National Land
   Code, and the class governs who may hold the title. This is the single most
   consequential thing about a Sarawak property and the one a calculator must
   never quietly decide — it is a question for a lawyer and the Land and Survey
   Department, so the tool raises it and stops there. */
const TITLE_TYPES = [
  { id:'mixed-zone',  label:'Mixed Zone Land',      note:'Generally transferable without a native-status restriction. Confirm the class on the title document itself.' },
  { id:'native-area', label:'Native Area Land',     note:'Transfer is restricted to persons of native status under the Sarawak Land Code. A non-native purchase is not a matter of price.', restricted:true },
  { id:'native-cust', label:'Native Customary Rights land', note:'NCR land carries restrictions and frequently unresolved documentation. Do not proceed on a calculator.', restricted:true },
  { id:'interior',    label:'Interior Area Land',   note:'Restricted class. Verify with the Land and Survey Department before anything else.', restricted:true },
  { id:'strata',      label:'Strata (parcel title)',note:'Common for apartments and condominiums. Check whether the strata title has actually issued or is still pending.' },
  { id:'unknown',     label:'Not yet verified',     note:'The class has not been established. Everything below is provisional until it is.', restricted:true },
];

const PROPERTY_TYPES = ['Condominium', 'Serviced apartment', 'Apartment / flat',
  'Terrace (single storey)', 'Terrace (2 storey)', 'Semi-detached', 'Detached / bungalow',
  'Shophouse', 'Commercial lot', 'Land'];

/* ==========================================================================
   PROPERTY CLASS — THE FIELD THE MODEL NEVER HAD

   The list above mixes two different things: the built form (a terrace, a
   bungalow) and the class of asset (a home, a shop, a bare parcel). The tool
   asked for it, printed it in the heading, put it in the URL and matched
   comparables on it — and then threw it away. dealModel never read it. So
   dealModel({...d, propertyType:'Land'}) and dealModel({...d, propertyType:
   'Condominium'}) returned byte-identical objects, and a bare parcel was shown
   a rental yield, a debt-service cover and a break-even rent.

   WHY THIS IS ITS OWN VOCABULARY AND NOT NAPIC'S.

   19-data-licence.js carries PROPERTY_CATEGORIES, and it would be tempting to
   branch on those. It is the wrong join. That list is an import schema — its
   own header says the fields are "the ones a NAPIC transaction actually
   carries... Category and tenure are theirs" — so keying the financial model
   to it would let an external record contract move the model. The mapping is
   also not one-to-one where it matters most: 'Land' has no single counterpart
   there, splitting across agricultural and four development subtypes that
   differ on planning, conversion and premium. So the class is defined here,
   and NAPIC's categories are mapped INTO it rather than the other way round.

   WHAT THE CLASS IS ALLOWED TO DECIDE — AND WHAT IT IS NOT.

   It decides whether a quantity EXISTS. It does not decide any rate. No fee,
   duty or tax below differs by class yet; those lines are still resolved
   identically for every class, which remains wrong and is recorded in the
   review queue rather than papered over here. Inventing class-specific rates
   would mean asserting figures nobody has verified, which is the one thing
   this registry exists to prevent.
   ========================================================================== */
const PROPERTY_CLASSES = {
  residential: { id:'residential', label:'Residential', letsToTenant:true, strataCharges:true,
    note:'A dwelling let to an occupier. Every default in this tool was written for this class.' },
  commercial:  { id:'commercial',  label:'Commercial',  letsToTenant:true, strataCharges:true,
    note:'A shop, office, industrial unit or commercial lot let to a tenant. The fee rulebook charges the lines whose rule is the same for any property; the lines whose rule differs by class and is not yet checked for commercial property read Unavailable, so the cash required is partial and names them — no rate is made up for the class. What the rulebook does not hold, a lender’s commercial terms or a tax charged on a commercial rent, is not priced here: check it with the lender and a tax adviser.' },
  land:        { id:'land',        label:'Land',        letsToTenant:false, strataCharges:false,
    note:'A bare parcel. It carries cost and it may appreciate, but it has no tenancy — so rent, vacancy, yield, debt-service cover and break-even rent are not quantities this asset has.' },
};
const PROPERTY_CLASS_IDS = ['residential', 'commercial', 'land'];

const PROPERTY_TYPE_CLASS = {
  'Condominium':'residential', 'Serviced apartment':'residential', 'Apartment / flat':'residential',
  'Terrace (single storey)':'residential', 'Terrace (2 storey)':'residential',
  'Semi-detached':'residential', 'Detached / bungalow':'residential',
  'Shophouse':'commercial', 'Commercial lot':'commercial',
  'Land':'land',
};

/* ==========================================================================
   THE TWO QUESTIONS AND THE OBJECTIVE — THE PROPERTY DECISION LAYER, P1
   (the owner's brief, 7 Oct 2026: briefs/README-property-decision-layer.md)

   What are you buying? — the class above (PROPERTY_CLASSES), set through the
   same override the calculator's Asset class select writes, and for a
   commercial class its subtype. How are you buying? — the purchase route.
   And, optionally, the objective, which decides which figures lead (L1/L2
   in the layout system) and nothing else: it never ranks, never reorders a
   column and never says which option is better (the owner's answers: the
   lens never reorders columns; no ranked risk ladder).

   ABSENT IS THE DEFAULT, AND THE DEFAULT IS WHAT EVERY DEAL ALREADY WAS.
   Every deal and every saved property was modelled as a subsale of its
   current class. So a deal holds no `route` until the reader answers with
   another route; subsale is the absence of the key (dealRoute), and a
   deal saved before the question existed and one answered "Subsale" are
   the same deal to every comparison (pmSame) — no saved property opens
   "changed since saved" because a question was added, and its figures are
   byte for byte what they were (model-test, p1-route).

   NEW DEVELOPMENT IS MODELLED (P4, the developer premium model:
   newDevModel, 75-property-grade.js). The price is the SPA price; the
   premium is set against a completed comparable the reader enters or
   names from their register; the progressive drawdown is the reader's own
   schedule — Sarawak's prescribed stage percentages (the Housing
   Development (Control and Licensing) Regulations, 2014, Third Schedule)
   are offered only as a labelled template the reader applies, never as a
   default — and its timing, the SPA month and the month of vacant
   possession are theirs to enter. Nothing of it changes a deal that has
   not entered it: interest during construction is a line of the cash
   required only once the schedule, its months and both dates are
   entered, and a developer's rebate only once entered, so a deal answered
   New development with nothing entered prints the subsale's figures,
   line for line.

   AUCTION IS MODELLED (P3, the auction risk mode: auctionModel,
   75-property-grade.js). Its terms — the deposit, what it is a share of,
   the days to pay the balance, the arrears the Proclamation of Sale passes
   to the buyer — are the reader's, entered from the Proclamation and its
   Conditions of Sale, and NEVER assumed: until they are entered, every
   figure resting on them is Unavailable. Nothing of the auction changes a
   deal that has not entered it (dealModel adds its lines only once
   entered), so a deal answered Auction with nothing entered prints the
   subsale's figures, line for line.
   ========================================================================== */
const PROPERTY_ROUTES = {
  newdev:  { id:'newdev',  label:'New development', modelled:true, phase:'P4' },
  subsale: { id:'subsale', label:'Subsale', modelled:true },
  auction: { id:'auction', label:'Auction', modelled:true, phase:'P3' },
};
const PROPERTY_ROUTE_IDS = ['newdev', 'subsale', 'auction'];
const DEFAULT_PROPERTY_ROUTE = 'subsale';
const dealRoute = (d) => (d && Object.hasOwn(PROPERTY_ROUTES, d.route) ? d.route : DEFAULT_PROPERTY_ROUTE);
/* What the fee rulebook does for a route it does not model: nothing of its
   own — the subsale's lines, said. */
/* On the auction route the rulebook's lines stand as for a transfer on the
   winning bid, with one exception the reader makes: their lawyer's quote
   for the legal fees, once entered, takes the place of the purchase legal
   fees (an auction has no SPA). The searches stay the rulebook's separate
   estimate, and the service tax is on the legal fees only (the owner, 21
   Oct 2026: the quote is legal fees only). */
/* On the new-development route the rulebook's lines stand as on any SPA:
   it prices the SPA, the loan and the transfer on the SPA price. A legal
   fee the developer pays, a cash rebate or another incentive is the
   reader's to enter, as one figure, and comes off the cash required. */
/* Each also says which of Sarawak's rules prices its purchase legal fees,
   as the rulebook read them (FEE_TABLE.routeRules, 1.3.0): not decided by
   the route, so the rulebook's line stands and the reader's lawyer's quote
   takes its place once entered. */
const newDevFeeNote = () => `The fee rulebook (${FEE_TABLE.version}) prices the SPA, the loan and the transfer on the SPA price as on any price. Its purchase legal fees are rule 1’s full scale; Sarawak’s rules charge three-quarters where your lawyer acts on the SPA alone, or the transfer alone (rules 2 and 3), so which applies turns on your lawyer’s engagement and is not decided here — enter your lawyer’s quote and it takes the rulebook’s place. A legal fee the developer pays for you, a cash rebate or another incentive is not assumed: enter its value as developer rebates and incentives and it comes off the cash required.`;
const auctionFeeNote = () => `The fee rulebook (${FEE_TABLE.version}) prices the transfer on the winning bid as on any price. Its purchase legal fees are rule 1’s full scale, which presumes an SPA; Sarawak’s rules do not settle the purchaser’s advocate’s share at auction (rules 3 and 13(b)), so it is not decided here — your lawyer’s quote for the legal fees, once entered, takes its place; the searches stay the rulebook’s separate estimate. No term of the sale is assumed: the deposit, the days to pay the balance and the arrears are the ones you enter from the Proclamation.`;
const feeRouteNote = (route) => (PROPERTY_ROUTES[route]?.modelled === false
  ? `The fee rulebook (${FEE_TABLE.version}) prices an SPA and the transfer; no ${route === 'auction' ? 'auction term — the deposit, the balance and its days, arrears a Proclamation of Sale passes to you —' : 'developer (HDA) term — progressive billing, a developer’s rebate or legal-fee arrangement —'} is applied until the ${PROPERTY_ROUTES[route].label.toLowerCase()} model arrives.`
  : null);

/* The commercial subtypes the brief names. A subtype is recorded and said;
   it sets no rate: no fee, duty or tax line in the rulebook differs between
   them, and none is invented. */
const COMMERCIAL_SUBTYPES = {
  'ground-retail': { id:'ground-retail', label:'Ground-floor retail' },
  'upper-floor':   { id:'upper-floor',   label:'Upper-floor shop/office' },
  'whole-shoplot': { id:'whole-shoplot', label:'Whole shoplot' },
  office:          { id:'office',        label:'Office' },
  industrial:      { id:'industrial',    label:'Industrial' },
};
const COMMERCIAL_SUBTYPE_IDS = Object.keys(COMMERCIAL_SUBTYPES);
const dealCommercialSubtype = (d) => (propertyClassOf(d) === 'commercial' && Object.hasOwn(COMMERCIAL_SUBTYPES, d?.commercialSubtype) ? d.commercialSubtype : null);

/* THE OBJECTIVE: which of the figures lead. `tiles` are the Scenario Lab's
   three figure tiles in the order they stand, each with its level; the
   first two lead (L1), the third qualifies them (L2). With none chosen the
   tiles are the ones /property has always opened on. Wording only says
   what leads — never which objective, route or property is the better. */
const PROPERTY_OBJECTIVES = {
  cashflow: { id:'cashflow', label:'Cash flow',            tiles:['cashflowMonthly', 'netYield', 'safeCashRequired'] },
  growth:   { id:'growth',   label:'Capital growth',       tiles:['valueLessLoanAtExit', 'safeCashRequired', 'cashflowMonthly'] },
  valueadd: { id:'valueadd', label:'Value add',            tiles:['safeCashRequired', 'valueLessLoanAtExit', 'irrPct'] },
  ownuse:   { id:'ownuse',   label:'Own use + investment', tiles:['cashflowMonthly', 'safeCashRequired', 'netYield'] },
};
const PROPERTY_OBJECTIVE_IDS = Object.keys(PROPERTY_OBJECTIVES);
const PROPERTY_OBJECTIVE_NONE = { id:null, label:'Not chosen', tiles:['safeCashRequired', 'cashflowMonthly', 'netYield'] };
const dealObjective = (d) => (d && Object.hasOwn(PROPERTY_OBJECTIVES, d.objective) ? PROPERTY_OBJECTIVES[d.objective] : PROPERTY_OBJECTIVE_NONE);

/* What a class's figures rest on in the rulebook, said where the class is
   chosen. Residential says nothing new: every default was written for it.
   Commercial: the rulebook's verified lines are written for any property —
   the transfer duty of Item 32(a), the loan agreement duty, Sarawak's
   advocates' scale, service tax and the valuation scale — and apply to a
   shop as they stand; the two rules that do turn on the class (the
   first-home exemption, residential only; the non-citizen transfer rates,
   8% residential and 4% other) are held and applied to no class; and what
   a lender offers on a commercial loan is the lender's, entered by the
   reader. Nothing in it is a rate this tool made up. */
/* The lines gated for a class (FEE_TABLE.classRules, 1.2.0), as the
   class's rulebook note lists them. */
const feeGatedFor = (cls) => Object.entries(FEE_TABLE.classRules.lines).filter(([id, r]) => !r.follows && r[cls] === 'gated')
  .map(([id, r]) => ({ title: FEE_TABLE.lines[id].label, state: feeGateWords(cls), what: r.whyBy?.[cls] || r.why, source: null }));
function propertyClassRulebook(cls) {
  if (cls === 'commercial') return {
    line: `Commercial: the fee rulebook (${FEE_TABLE.version}) charges the lines whose rule is the same for any property; a line whose rule differs by class and is not yet checked for commercial property reads Unavailable, and the cash required is partial and names it — no rate is made up for the class.`,
    /* Each rule that does turn on the class, with its standing in the
       rulebook and its source; then what the rulebook does not hold. */
    differs: [
      ...feeGatedFor('commercial'),
      ...FEE_TABLE.notApplied.filter(x => x.id === 'firstHome' || x.id === 'nonCitizen').map(x => ({ title: x.title, state: 'Held in the rulebook, not applied', what: x.what, source: x.source || null })),
      { title: 'A lender’s terms for a commercial loan', state: 'Not in the rulebook', what: 'The margin of finance and the tenure are the lender’s policy: enter the ones you are offered.', source: null },
      { title: 'A tax charged on a commercial rent', state: 'Not in the rulebook', what: 'Not priced here: check it with a tax adviser.', source: null },
    ] };
  if (cls === 'land') return { line: `${PROPERTY_CLASSES.land.note} The fee rulebook (${FEE_TABLE.version}) charges the lines whose rule is the same for any property; a line not yet checked for land reads Unavailable, and the cash required is partial and names it.`, differs: feeGatedFor('land') };
  return null;
}

/* NAPIC's five categories, mapped INTO the three classes. The header above
   promised this mapping and for one release it did not exist — the promise was
   a comment with nothing under it. It is one-way and lossy on purpose: an
   industrial unit lets to a tenant like a commercial one and is treated so;
   agricultural and development land are both bare parcels for the purpose of
   deciding which quantities exist. Nothing here sets a rate. */
const NAPIC_CATEGORY_CLASS = {
  residential:'residential', commercial:'commercial', industrial:'commercial',
  agricultural:'land', development:'land',
};
const propertyClassOfCategory = (categoryId) => NAPIC_CATEGORY_CLASS[String(categoryId || '').toLowerCase()] || null;

/* The reader can override the inferred class, because the built form does not
   always settle it — a shophouse lived in is not a commercial letting, and a
   bungalow run as a homestay is not a residential one. The override is stored
   separately from the inference so that changing the property type does not
   silently discard a decision the reader made. */
function propertyClassOf(d) {
  const o = d && d.propertyClassOverride;
  if (o && PROPERTY_CLASSES[o]) return o;
  /* Type first; a NAPIC category on the record second; residential last, which
     is the class every default here was written for. */
  return PROPERTY_TYPE_CLASS[d && d.propertyType] || propertyClassOfCategory(d && d.category) || 'residential';
}
/* Whether the class came from the reader or from the type, so the report can
   say which. A fallback means the stored type is not one this build knows. */
function propertyClassSource(d) {
  if (d && d.propertyClassOverride && PROPERTY_CLASSES[d.propertyClassOverride]) return 'reader';
  if (PROPERTY_TYPE_CLASS[d && d.propertyType]) return 'type';
  return propertyClassOfCategory(d && d.category) ? 'category' : 'fallback';
}

/* Every input carries where its number came from. A figure a developer quoted
   and a figure taken from a transacted comparable are not the same evidence,
   and a report that presents them identically is overstating what it knows. */
const EVIDENCE = [
  { id:'verified',  label:'Verified transaction', rank:5, note:'A transacted price or a signed tenancy you have seen.' },
  { id:'public',    label:'Public data',          rank:4, note:'Published by an authority or a listed source.' },
  { id:'user',      label:'You supplied',         rank:3, note:'A figure you entered from your own knowledge.' },
  { id:'developer', label:'Developer supplied',   rank:2, note:'Quoted by a seller or their agent. Treat projections from this source with care.' },
  { id:'estimated', label:'Estimated',            rank:1, note:'Derived from a range or a comparable rather than observed directly.' },
  { id:'assumed',   label:'Assumed',              rank:0, note:'A default carried by this tool. Not evidence.' },
  /* Below "assumed", because an assumption is at least a position someone took.
     A seeded number is one nobody chose for this property.

     This class exists because the calculator opened every city with the same
     Kuching-derived price and rent and labelled them "You supplied" and
     "Estimated" — so a first-time reader in Sibu met RM572,000 attributed to
     themselves, having supplied nothing. That is not a display bug. It is the
     tool misstating where a figure came from, on the two numbers that drive
     every output on the page. */
  { id:'illustrative_default', label:'Illustrative default', rank:-1,
    note:'Carried by this tool as a starting number. Nobody chose it for this property and no market was consulted. Replace it before relying on any output.' },
];
const evidenceOf = (id) => EVIDENCE.find(e => e.id === id) || EVIDENCE[EVIDENCE.length - 1];

/* Which figures the reader has actually touched.
   ---------------------------------------------------------------------------
   Stored evidence cannot answer this on its own: a saved deal carries whatever
   label was written when it was created, and the defaults were written as
   "user" before anyone typed anything. So the answer comes from the edit
   itself. A field is the reader's when the reader changed it, and until then it
   is what this tool seeded, whatever the stored label says. */
const isTouched = (d, k) => !!d?.touched?.[k];
function markTouched(d, k) {
  d.touched = { ...(d.touched || {}), [k]: true };
  /* The evidence grade follows the edit for the driving figures, so the reader
     does not have to find a second control to say what they just did. They can
     still upgrade it to a verified transaction afterwards. */
  if (EVIDENCE_DRIVERS.includes(k) && (d.evidence?.[k] === 'illustrative_default' || !d.evidence?.[k]))
    d.evidence = { ...(d.evidence || {}), [k]: 'user' };
}
/* The figures whose provenance is displayed and whose grade drives the report's
   own evidence assessment. */
const EVIDENCE_DRIVERS = ['price', 'rent', 'maintenance', 'sqft'];

/* WHICH OF THOSE A CLASS ACTUALLY HAS.
   ---------------------------------------------------------------------------
   The list above is the residential set, and it was applied to everything. A
   bare parcel was told that four figures drive its every output and that two
   of them are rent and a service charge — for an asset the model now declines
   to compute a rent or a service charge for. Naming a figure as load-bearing
   and then withholding it is a worse position than either on its own.

   An excluded driver leaves the DIVISOR too, at the call site below. Scoring
   it as a zero would read as "no evidence for the rent" rather than "this
   asset has no rent", and would cap the class's evidence score at half however
   well sourced the figures it does have.

   Land area is a known gap rather than an oversight: a parcel's size lives in
   landSqft and the evidence vocabulary has no key for it, so a parcel's area
   is currently unscored. Adding one means deciding how a figure quoted in
   points is evidenced, which is its own piece of work. */
function evidenceDriversFor(d) {
  return PROPERTY_CLASSES[propertyClassOf(d)].letsToTenant
    ? EVIDENCE_DRIVERS
    : EVIDENCE_DRIVERS.filter(k => k !== 'rent' && k !== 'maintenance');
}

/* Whether an input means anything for this deal's class. A bare parcel has
   no tenancy, so no rent and no vacancy; and no strata, so no service charge.
   The model withholds what depends on them, and every list that names inputs
   — the review queue, the ranked drivers, the break-points — has to withhold
   them too, or it ranks and queues figures the page says are not used. */
function propertyInputApplies(d, k) {
  const cls = PROPERTY_CLASSES[propertyClassOf(d)];
  if (!cls.letsToTenant && (k === 'rent' || k === 'vacancyPct')) return false;
  if (!cls.strataCharges && k === 'maintenance') return false;
  return true;
}

/* THE REVIEW QUEUE — ONE LIST, NOT TWENTY SCATTERED WARNINGS.
   ---------------------------------------------------------------------------
   Every seeded figure was already marked at the input and in the evidence card,
   which answers "is this one mine?" wherever a reader happens to be looking.
   It does not answer the question they actually arrive with, which is "how much
   of this answer is still the tool's?" — and that one cannot be answered by
   scrolling, because the fields are spread across nine numbered groups.

   `affects` is the point of each row. Knowing a figure is a sample is not
   useful on its own; knowing that the vacancy rate is a sample AND that it sets
   the break-even rent tells the reader whether to fix it before reading the
   result. Rows are ordered by how hard the figure pushes the outputs. */
/* `fmt` carries the unit. A bare "572000" beside "4.3" beside "9" is three
   numbers the reader has to decode before they can judge any of them, and the
   whole purpose of this list is to be judged at a glance. Maintenance is per
   month here because that is how it is entered — dealModel multiplies by 12. */
const PROPERTY_REVIEW = [
  { k:'price',       label:'Purchase price',   fmt:v => fmtMoney(v, 'MYR', 0),
    affects:'Every cash figure, the loan, the duty and the yield.' },
  { k:'rent',        label:'Expected rent',    fmt:v => `${fmtMoney(v, 'MYR', 0)} a month`,
    affects:'Monthly position, break-even rent and the whole income case.' },
  { k:'sqft',        label:'Built-up area',    fmt:v => `${fmtNum(v, 0)} sq ft`,
    affects:'Price per square foot and the maintenance charge derived from it.' },
  { k:'maintenance', label:'Maintenance',      fmt:v => `${fmtMoney(v, 'MYR', 0)} a month`,
    affects:'Monthly position and break-even rent.' },
  { k:'ratePct',     label:'Interest rate',    fmt:v => fmtPct(v, 2),
    affects:'The instalment, and through it the break-even rent and cover.' },
  { k:'vacancyPct',  label:'Vacancy',          fmt:v => fmtPct(v, 0),
    affects:'Effective rent and the rent needed to break even.' },
  { k:'downPct',     label:'Deposit',          fmt:v => `${fmtPct(v, 0)} of price`,
    affects:'Cash to complete, the loan and the margin of finance.' },
  { k:'apprecPct',   label:'Appreciation',     fmt:v => `${fmtPct(v, 1)} a year`,
    affects:'The exit value and every ten-year return figure.' },
  { k:'tenureYears', label:'Loan tenure',      fmt:v => `${fmtNum(v, 0)} years`,
    affects:'The instalment and the total interest paid.' },
  { k:'holdYears',   label:'Holding period',   fmt:v => `${fmtNum(v, 0)} years`,
    affects:'The exit case and the annualised return.' },
];

/* A field is on the queue when the reader has not touched it. Deliberately not
   "when it differs from the default" — a reader who types the seeded number
   themselves has made a decision about it, and a queue that kept nagging them
   would train them to ignore it. */
function propertyReviewQueue(d) {
  return PROPERTY_REVIEW.filter(f => !isTouched(d, f.k) && propertyInputApplies(d, f.k));
}

/* AN ENTRY THE MODEL CANNOT MEAN (QT-001–003, 14 Oct 2026). A price of
   −RM500,000 was taken, and the calculator showed "Cash required −RM27.3k";
   a 150% deposit, RM618.4k; a price of 0, RM29.9k for a free property.
   Refused at the box, which keeps its figure and says why — as an emptied
   box already is. Growth and appreciation may fall, and the alternative
   return may be negative; every other figure is an amount, an area, a
   count or a share. Returns the reason, or null. */
const DEAL_SIGNED = new Set(['rentGrowthPct', 'apprecPct', 'equityReturnPct']);
/* The calculator's own boxes: the figures a link may set and the box guard covers. */
const DEAL_BOX_KEYS = new Set(['sqft', 'landSqft', 'parking', 'price', 'bankValuation', 'bookingDepositPaid', 'renovation', 'renoRentUpliftPct', 'renoValueRecoveryPct',
  'downPct', 'ratePct', 'tenureYears', 'rent', 'rentGrowthPct', 'vacancyPct', 'maintenance', 'sinkingFund', 'assessment', 'quitRent', 'insurance', 'mgmtPct',
  'repairReservePct', 'leasingFeeMonths', 'renewalFeeMonths', 'mgmtMinMonthly', 'tenancyMonths', 'daysToFirstTenant', 'depositMonths', 'repairApprovalLimit',
  'inspectionsPerYear', 'arrearsChaseDays', 'apprecPct', 'sellMonths', 'agentPct', 'exitLegalPct', 'equityReturnPct']);
const DEAL_SHARE = new Set(['renoRentUpliftPct', 'renoValueRecoveryPct', 'downPct', 'ratePct', 'vacancyPct', 'mgmtPct', 'repairReservePct', 'agentPct', 'exitLegalPct']);
/* A TENANCY OF AT LEAST A MONTH (the 20 Oct 2026 sweep, managed-5). The
   placement fee is charged once a tenancy, so the model counts tenancies a
   year as 12 ÷ the months. A 0 or a half was taken and silently counted as
   one month — twelve placement fees a year, the whole gross rent of the
   sample — while the box still said 0. Refused at the box and skipped in a
   link, as a price of 0 is. */
function dealEntryRefused(k, v) {
  if (!Number.isFinite(v)) return 'needs a number';
  if (k === 'price' && !(v > 0)) return 'needs a price above 0 — the model cannot price a purchase with no price';
  if (DEAL_SIGNED.has(k)) return null;
  if (v < 0) return 'cannot be negative';
  if (k === 'tenancyMonths' && v < 1) return 'needs at least 1 month — the placement fee is charged once a tenancy, so a shorter one cannot be priced';
  if (DEAL_SHARE.has(k) && v > 100) return 'cannot be above 100%';
  return null;
}

/* What to show for a figure the reader has not touched: what it actually is. */
const shownEvidence = (d, k) =>
  (EVIDENCE_DRIVERS.includes(k) && !isTouched(d, k) && !d?.userStarted)
    ? 'illustrative_default'
    : (d.evidence?.[k] || 'assumed');

/* WHICH INPUT BOXES SAY THEY HOLD THE TOOL'S NUMBER (N2c, the 5 Oct audit).
   The calculator tagged four of its ten seeded figures at the box —
   price, rent, maintenance and built-up area, the evidence drivers — and
   the deposit, the rate, the tenure, the vacancy, the holding period and
   the growth rate sat beside them untagged, read as the reader's own. Every
   figure on the review queue is tagged while it is the tool's: a driver as
   its evidence says (shownEvidence), any other while nobody has touched it
   and the deal was not started blank — and, as the queue, only where this
   class uses it. */
const inputIsSeeded = (d, k) => (EVIDENCE_DRIVERS.includes(k)
  ? evidenceDriversFor(d).includes(k) && shownEvidence(d, k) === 'illustrative_default'
  : PROPERTY_REVIEW.some(f => f.k === k) && propertyInputApplies(d, k) && !isTouched(d, k) && !d?.userStarted);

/* Named rather than inline, so Reset restores exactly what a first visit sees.
   These are the seeded figures the review queue lists and the evidence card
   calls illustrative defaults — the two must not be able to disagree about
   what "default" is, which they would the moment there were two copies. */
const PROPERTY_DEFAULT_DEAL = {
  /* where */
  city:'kuching', district:'Tabuan', projectId:'p1',
  propertyType:'Condominium', titleType:'strata', remainingLease:88,
  /* size */
  sqft:1050, landSqft:0, parking:1,
  /* purchase */
  price:572000, bankValuation:0, renovation:25000, downPct:10, ratePct:4.30, tenureYears:35,
  /* What the renovation buys. The share of the entered rent that depends on
     it, and the share of the spend a buyer will pay for at exit. Both default
     to nought — which is what the model always assumed, silently: the rent
     stood whole and the spend vanished at the sale. Stated now, and movable. */
  renoRentUpliftPct:0, renoValueRecoveryPct:0,
  /* Written by the calculator and read by the model, so they belong in the
     default deal: without a default the shared address could not carry them,
     and a recipient saw a different reserve, deposit and own use. The values
     are what the model already assumed when they were absent. */
  reserveMonths:3, bookingDepositPaid:0, ownUseWeeks:0,
  /* Which value a lender lends against. The lower of price and valuation is
     the common default and not a universal rule; replace it with the selected
     lender's actual policy when one is known. */
  valuationRule:'lower_of',
  /* income */
  rent:1850, rentGrowthPct:2.5, vacancyPct:9,
  /* running costs, annual unless stated */
  maintenance:294, sinkingFund:0, assessment:800, quitRent:300, insurance:450,
  mgmtPct:0, repairReservePct:5,
  /* management operations — specification P1-7. A management fee percentage on
     its own says what the service costs and nothing about what it does, which
     is the half a landlord actually has to judge. */
  selfManaged:true, leasingFeeMonths:1, renewalFeeMonths:0.5, mgmtMinMonthly:0,
  tenancyMonths:24, daysToFirstTenant:60, repairApprovalLimit:500,
  inspectionsPerYear:2, arrearsChaseDays:7, ownerReportCadence:'monthly',
  tenantPaysUtilities:true, depositMonths:2,
  /* exit */
  holdYears:10, apprecPct:3.0, sellMonths:6, agentPct:2.0, exitLegalPct:0.5,
  /* comparison */
  equityReturnPct:7.0,
  /* Quotes the reader has been given, not assumptions this tool makes.
     Null until entered, so nothing appears until there is something real. */
  /* Who is selling. The exit charge genuinely differs, and the old model
     assumed this silently while saying so on only one screen. */
  disposerCategory:'citizen',
  /* Null means "follow the property type". Set only when the reader overrides
     the inferred class; kept separate so changing the type does not discard it. */
  propertyClassOverride:null,
  flatQuotePct:null, flatQuoteAmount:null, flatQuoteYears:null,
  mrtaPremium:null, mltaPremiumAnnual:null,
  /* The owner's top marginal band. Null means not stated, and every figure
     derived from it then reads as pre-tax rather than quietly as net. This
     product holds no schedule of Malaysian personal rates: they are set each
     Budget, and a stale table stated confidently is worse than none. */
  marginalTaxPct:null,
  /* provenance per figure */
  evidence: { price:'user', rent:'estimated', maintenance:'developer', vacancyPct:'assumed',
              apprecPct:'assumed', sqft:'developer', titleType:'assumed' },
  /* answers to the Sarawak checklist, keyed by check id */
  checks: {},
};
/* THE HOLDING PERIOD IS A WHOLE NUMBER OF YEARS, FROM ONE TO THIRTY.
   The model runs rent year by year, so a hold of 7.5 took seven years of rent
   and priced the sale, the loan balance and the gains tax at 7.5; the year
   table beside it rounded to eight and named a sale after the stated hold. And
   the table stopped at thirty while the input took forty, so "every possible
   exit" was missing the model's own. One rule, applied wherever a hold enters
   — the input, the address, a stored deal and the model itself — so no
   surface can see a hold another surface does not. */
const HOLD_YEARS_MAX = 30;
const normHoldYears = (v) => clamp(Math.round(num0(v)) || 1, 1, HOLD_YEARS_MAX);

/* A deep-ish copy on boot: `evidence` and `checks` are objects, and handing the
   live default out by reference would let the first edit rewrite the constant
   that Reset restores from. */
State.deal = store.read('deal', null) || {
  ...PROPERTY_DEFAULT_DEAL,
  evidence: { ...PROPERTY_DEFAULT_DEAL.evidence },
  checks: { ...PROPERTY_DEFAULT_DEAL.checks },
};
/* A deal saved before the hold was normalised can carry 7.5 or 40. */
State.deal.holdYears = normHoldYears(State.deal.holdYears);
/* The address follows the deal. Every input change saves, and the save
   rewrites the address, so the next render's read of the address finds what
   is already on screen — the write-before-read that stops a stale link from
   undoing the reader's last change. */
const saveDeal = () => {
  /* Which saved property the deal is the working copy of, and which of its
     scenarios is open (71-property-models.js) — null for a deal not saved as
     a property. Written with the deal, so a reload reopens the same one; a
     deal built without them (the launcher's, a test's) is not a property. */
  if (!('modelId' in State.deal)) State.deal.modelId = null;
  if (!('scenarioId' in State.deal)) State.deal.scenarioId = null;
  store.write('deal', State.deal);
  /* /property serves the calculator as well as /property/calculator. Syncing
     on one path only left /property's address stale, and the next render
     read the stale deal back over the edit just made. */
  if (State.view === 'property') syncPropertyUrl(State.deal);
};

/* ---------------------------------------------------------- shareable state */
/* The city used to be read out of the URL and then deleted from it, because
   re-reading it on every render locked the page to whatever the link said and
   undid the reader's next change. Deleting it fixed the lock and broke sharing:
   /property/calculator?city=sibu loaded Sibu and then showed a bare path, so a
   refresh, a bookmark or a pasted link no longer reproduced what was on screen.

   Both problems come from treating the URL as an inbox. It is state. It is read
   on arrival, and written whenever a control changes — and because the write
   happens before the re-render, what the next render reads back already agrees
   with the deal. No flag, no consumed parameter, and no lock. */
const slugParam = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const matchBySlug = (list, want) => list.find(x => slugParam(x) === slugParam(want));

/* A DEAL'S DISTRICT IS ONE OF ITS CITY'S.
   The calculator's district select, the address and every locality lookup
   read a district from the city's own list. A register record carried
   whatever was typed as its "Area or district", or null where nothing was,
   and opening it in the calculator put that into the deal: "Demand — null",
   "No sourced transactions recorded in null", the select showing City
   centre; and a typed "Jalan Pedada" was modelled while the select showed
   Town centre and the link carried a district no recipient could match.
   listedDistrict finds a name on the city's list whatever its case or
   spacing. dealDistrict is the district a deal is modelled at: the one it
   names when the city lists it, else the stand-in offered where the city
   lists that, else the city's first — which is what choosing the city
   does. */
const listedDistrict = (city, want) => {
  const def = SARAWAK_CITIES.find(c => c.id === city);
  return def && want ? matchBySlug(def.districts, want) || null : null;
};
const dealDistrict = (city, want, standIn) => {
  const def = SARAWAK_CITIES.find(c => c.id === city);
  if (!def) return want;
  return listedDistrict(city, want) || listedDistrict(city, standIn) || def.districts[0];
};
/* A deal saved from such a record is put on its city's list when it loads. */
State.deal.district = dealDistrict(State.deal.city, State.deal.district);

/* THE WHOLE DEAL IN THE ADDRESS, NOT THREE FIELDS OF IT.
   ---------------------------------------------------------------------------
   The address carried city, district and type; a pasted link reproduced the
   place and none of the figures, so "look at this deal" sent someone the
   default deal in the right town. `d=` now carries every input that differs
   from the default, with its evidence grade and whether it was entered — the
   three things the receiving calculator needs to show the same screen and say
   the same things about where each figure came from.

   Compact and readable rather than JSON: `price:600000~rent:2000~
   evidence.rent:user~touched:price,rent`. Values are typed by the default
   they replace, so a string cannot land in a number field, and strings are
   limited to the short enumerations the deal actually holds. Anything the
   default deal does not know is dropped on the way in. */
const SHARE_SKIP = new Set(['city', 'district', 'propertyType', 'evidence', 'checks', 'touched', 'userStarted']);
const SHARE_KEYS = Object.keys(PROPERTY_DEFAULT_DEAL).filter(k => !SHARE_SKIP.has(k));
const SHARE_STR = /^[\w .,'()\/-]{0,40}$/;

/* THE DECISION LAYER'S ANSWERS (P1, P2) — NOT IN THE DEFAULT DEAL, ON PURPOSE.
   Each is absent until the reader gives it, so a deal from before these
   questions existed is the same object it was (see PROPERTY_ROUTES). They
   travel in the address as the default deal's fields do, each typed by its
   own parser rather than by a default it does not have: an enumeration
   only in its own words, a sum only as digits as written. A parser's
   undefined is "not a value this field takes", and the part is skipped.
   The comparables a deal names do not travel: they are records in this
   browser's register, and a recipient has none of them. */
const SUBSALE_TENANCY = {
  vacant:   { id:'vacant',   label:'Vacant possession' },
  tenanted: { id:'tenanted', label:'Sold with a tenant in place' },
  unknown:  { id:'unknown',  label:'Not known yet' },
};
const SUBSALE_CONDITION = {
  asnew:       { id:'asnew',       label:'As new' },
  good:        { id:'good',        label:'Good' },
  fair:        { id:'fair',        label:'Fair — some work' },
  work:        { id:'work',        label:'Needs work' },
  uninspected: { id:'uninspected', label:'Not inspected' },
};
const PRICE_TARGET_KINDS = ['monthly', 'yield'];

/* THE COMMERCIAL MODELS' ANSWERS (P5: commercialModel, 75-property-grade.js).
   FOUR RENTS, NEVER MIXED, each in its own field and none written from
   another: the contract rent is the tenancy's (tenancy and tenancyRent,
   the subsale's own fields — one tenancy, asked once); the asking rent is
   what is asked for this unit (cmAskingRent); the observed comparable rent
   is the median of the achieved rents the reader names from their register
   (rentComparableIds — this browser's records, so they do not travel in
   the address, as comparableIds do not); and the model rent is the
   calculator's expected rent (rent) — the reader's assumption, the one the
   renewal is modelled at. The unit and location fields are the reader's
   record, each with where it came from: the frontage, corner or
   intermediate, the floor, parking and loading, the current tenant and
   their business, the lease expiry, the escalation and the deposit as the
   tenancy states them, and the fit-out a re-let would need. No catchment
   or footfall figure exists here: there is no source for one, and none is
   made up. Words, not figures, where the tenancy's own words are the
   record (the escalation, the floor, parking and loading). */
const CM_POSITIONS = {
  corner:       { id:'corner',       label:'Corner' },
  intermediate: { id:'intermediate', label:'Intermediate' },
};
/* The tenancy, in the commercial section's words (the same three answers). */
const CM_TENANCY_WORDS = { tenanted: 'Tenanted', vacant: 'Vacant', unknown: 'Not known yet' };

/* THE AUCTION RISK MODE'S ANSWERS (P3). What the deposit is a share of is
   the Proclamation's to say — some state the reserve price, the Malaysian
   Bar's guidance speaks of the purchase price — so it is asked, never
   assumed. */
const AUCTION_DEPOSIT_OF = {
  reserve: { id:'reserve', label:'Of the reserve price' },
  bid:     { id:'bid',     label:'Of the winning bid' },
};
/* THE CHECKLIST, before any auction figure is called final. Drawn from the
   guidance the Malaysian Bar publishes on buying at an auction — cited as
   guidance, never as a rule of this tool's: each item says what to find
   out, in the guidance's words where it has them, and where it is said. */
const AUCTION_GUIDANCE = {
  bar2019: { title: 'Buying property at an auction — Zemilah Mohd Noor, The Star, 4 March 2019, published by the Malaysian Bar',
    url: 'https://www.malaysianbar.org.my/conveyancing_practice/buying_property_at_an_auction.html' },
  bar2006: { title: 'LAW & REALTY: Making a bid at a public auction — Andrew Wong, the Bar Council’s Conveyancing Practice Committee, The Sun, 30 June 2006, published by the Malaysian Bar',
    url: 'https://www.malaysianbar.org.my/conveyancing_practice/law_realty_making_a_bid_at_a_public_auction.html' },
  bar2008: { title: 'Auction caution — Bhag Singh, The Star, 11 March 2008, published by the Malaysian Bar',
    url: 'https://www.malaysianbar.org.my/news_features/law_article_auction_caution.html' },
};
const AUCTION_CHECKS = {
  occupancy: { id:'occupancy', label:'Occupancy', sources:['bar2019', 'bar2006', 'bar2008'],
    what:'Whether the property is occupied or vacant, and whether the occupant is a tenant or the owner. The guidance says the bank has no obligation to give vacant possession: the buyer takes possession at their own cost.' },
  title: { id:'title', label:'Title and encumbrances', sources:['bar2019', 'bar2008'],
    what:'Whether the title has been issued, any encumbrance — a private caveat among them — affecting it, and whether the state authority’s consent is needed for the transfer. A land search; the guidance notes a property is commonly sold subject to the charges and caveats on it.' },
  charges: { id:'charges', label:'Outstanding charges', sources:['bar2019', 'bar2006'],
    what:'Outstanding maintenance fees, quit rent, assessment and charges for electricity, water, waste or sewerage — and whether the Proclamation passes them to you or pays them out of the purchase money.' },
  developer: { id:'developer', label:'Developer status', sources:['bar2019', 'bar2006'],
    what:'Where no title has been issued, whether the developer is still around or has been wound up, and its consent to the transfer, which the guidance says is the purchaser’s to obtain.' },
  condition: { id:'condition', label:'Repair condition', sources:['bar2019', 'bar2008'],
    what:'The condition of the property and what repair and renovation will cost. The guidance warns that photographs may not show its real state; inspect it if you can.' },
  proclamation: { id:'proclamation', label:'The Proclamation’s terms', sources:['bar2019', 'bar2006'],
    what:'The Proclamation of Sale and its Conditions: the deposit, the days to pay the balance — the guidance says usually 90 or 120 — and whether an extension may be granted, and at what interest.' },
};
const AUCTION_CHECK_IDS = Object.keys(AUCTION_CHECKS);
/* THE SHOW-UNIT QUESTIONS (the owner, 27 Nov 2026): what to find out from
   the agent or the developer at a new development before its figures are
   relied on. Questions, not verdicts, and this tool's own words: each says
   what to find out and from what — the floor plan, the SPA, the site, the
   developer's completed projects — never the show unit or the brochure.
   None moves a figure or the grade; the last points at the inputs this
   route already takes. Ticked once found out (ndChecks), as the auction's
   checklist is. */
const ND_CHECKS = {
  layout: { id:'layout', label:'Layout and room sizes',
    what:'Whether each bedroom takes the bed you need, where the kitchen and bathrooms sit, and which walls are structural or shared and cannot be removed — from the developer’s floor plan with its dimensions, not from the show unit’s furniture.' },
  fittings: { id:'fittings', label:'What is included',
    what:'Which of the show unit’s kitchen, wardrobes, air-conditioning, lights and furniture are in the SPA’s schedule of fittings and finishes, and which are the show unit’s only. Confirm against the SPA, in writing.' },
  services: { id:'services', label:'Service rooms on or near your floor',
    what:'Which floors hold the water tanks, pump rooms, refuse rooms, electrical rooms or other service and shared rooms, and whether any sits on, above or beside your unit.' },
  surroundings: { id:'surroundings', label:'What is next to the site',
    what:'Telecommunication towers, substations, waste or sewage facilities, factories, cemeteries or roads planned nearby — walk the site, and ask the local council what is approved around it.' },
  parking: { id:'parking', label:'Your parking bays',
    what:'Where the bays are, whether two bays sit side by side or one behind the other, and the route from the entrance to them — how many ramps and turns.' },
  developer: { id:'developer', label:'The developer’s record',
    what:'How many projects it has completed and handed over, whether on time and with what defects, and any award it names — from its completed projects, which you can visit, not from its brochure.' },
  incentives: { id:'incentives', label:'Discount, cashback and the costs',
    what:'The discount on the price, as against any cashback paid after signing — they are not the same thing; the booking fee and whether it is refundable; who pays the legal fees and the stamp duty; and the interest during construction. Then enter the figures below: the rebates and incentives, your lawyer’s quote and the drawdown schedule.' },
};
const ND_CHECK_IDS = Object.keys(ND_CHECKS);
/* The arrears a Proclamation may pass to the buyer, each entered on its own
   (the brief's four: maintenance, quit rent, assessment and utilities). */
const AUCTION_ARREARS = [
  ['arrearsMaintenance', 'Maintenance and sinking fund'],
  ['arrearsQuitRent', 'Quit rent'],
  ['arrearsAssessment', 'Assessment'],
  ['arrearsUtilities', 'Utilities'],
];
/* The reader's own comparable prices, typed — beside any named from the
   register (priceGap) — up to three. */
const AUCTION_COMP_KEYS = ['auctionComp1', 'auctionComp2', 'auctionComp3'];
/* THE BID CEILING (the validation pass, audit #4, 10 Oct 2026): the
   highest winning bid at which the effective acquisition cost stays at or
   under a ceiling the reader sets — a cost of their own, all in, or the
   median of their comparables less a margin they choose. Neither is
   assumed: with no ceiling entered there is no solve, and a margin without
   that median is Unavailable (auctionBidCeiling, 75-property-grade.js).
   The median was called "the market value" until 23 Oct 2026, when the
   owner renamed it "your comparables’ median" wherever the auction route
   said it: the reader's own records are not a valuation (Day-10 OP-01). */
const AUCTION_CAP_KINDS = {
  cost:   { id:'cost',   label:'A cost, all in', unit:'RM', words:'an effective acquisition cost of at most' },
  margin: { id:'margin', label:'Under your comparables’ median by', unit:'%', words:'your comparables’ median less' },
};

/* WHICH ROUTE × ASSET COMBINATIONS A MODEL IS WRITTEN FOR (the validation
   pass, audit #4: "unsupported combinations are gated, never silently run
   on residential logic"). Each entry names what is NOT run for the
   combination and why; the rest of the route's model runs as it does for
   any class. Written out in the handoff's results/mode-contracts.md.
   - New development × land: the developer premium model prices a
     building bought off plan — a drawdown by building stages, vacant
     possession, a completed unit to set the premium against. A bare
     parcel has none of these, so the route's figures are not run for it
     (no construction interest enters the cash required, whatever is
     entered); the calculator's own figures stand, as a subsale's.
   - New development × commercial: the model runs on the reader's own
     schedule and comparable, but Sarawak's prescribed stage percentages
     and the 18-month defect liability are those of the forms for housing
     accommodation (the Housing Development (Control and Licensing)
     Regulations, 2014): they are not offered or stated for a commercial
     unit, whose SPA sets its own.
   - Auction × land: a bare parcel has no strata body, so there are no
     maintenance or sinking-fund arrears to pass on — that input is not
     asked and not counted. */
const ROUTE_ASSET_GATES = {
  'newdev|land': { scope: 'route', what: 'the developer premium model',
    why: 'The developer premium model prices a building bought off plan — stages of construction, vacant possession, a completed unit to set the premium against. A bare parcel has none of these, so it is not run for land: the figures below are the calculator’s own, as for a subsale.' },
  'newdev|commercial': { scope: 'template', what: 'Sarawak’s prescribed stage percentages and the defect liability period',
    why: 'Sarawak’s prescribed stages and its 18-month defect liability are those of the sale and purchase forms for housing accommodation (the 2014 Regulations). They are not offered or stated for a commercial unit: its SPA sets its own stages and terms — enter yours.' },
  'auction|land': { scope: 'input', what: 'maintenance and sinking-fund arrears',
    why: 'A bare parcel has no strata body, so there are no maintenance or sinking-fund arrears to pass on.' },
};
const routeAssetGate = (d) => ROUTE_ASSET_GATES[`${dealRoute(d)}|${propertyClassOf(d)}`] || null;

/* REFURBISH OR NOT (the owner's approval of 10 Oct 2026): where each of
   the reader's figures came from, as its D6 badge says it — their own
   estimate (Yours), a quotation they were given (Quoted, no supplier
   named), or a figure put in to see the arithmetic (Placeholder). */
const RF_BASES = {
  yours:       { id:'yours',       label:'My estimate',      kind:'yours' },
  quoted:      { id:'quoted',      label:'A quotation',      kind:'quoted' },
  placeholder: { id:'placeholder', label:'A placeholder',    kind:'placeholder' },
};
/* The four options, in this order always: the lens never reorders them,
   and nothing ranks them. */
const RF_OPTIONS = [
  { id:'none',    label:'Do nothing' },
  { id:'refurb',  label:'Refurbish', keys:{ cost:'rfRefurbCost', uplift:'rfRefurbUplift', void:'rfRefurbVoid', basis:'rfRefurbBasis' } },
  { id:'upgrade', label:'Upgrade',   keys:{ cost:'rfUpgradeCost', uplift:'rfUpgradeUplift', void:'rfUpgradeVoid', basis:'rfUpgradeBasis' } },
  { id:'sell',    label:'Sell' },
];
/* COST LINES WITH PROVENANCE (QT-03, the owner's approval of 10 Oct 2026,
   on the fee rulebook's pattern). A renovation or improvement cost — the
   calculator's renovation and furnishing, Refurbish's and Upgrade's works —
   can be entered as lines, each recording what it is (item), the amount in
   ringgit, where it came from (source: free text the reader types, the only
   place a business's name can appear, and only as they typed it), its date,
   what it includes and excludes, and its kind:
   - Quoted: a written quote the reader was given (the Quoted badge) — it
     names its source and its date, or it is not a quote;
   - Estimate: the reader's own (Yours);
   - Placeholder: a figure put in to see the arithmetic (Placeholder).
   A total carries the weakest line's badge (KIND_ORDER) and says how much
   of it rests on estimates — the Estimate and Placeholder lines. The lines
   are the cost: writing them writes their total to the single figure every
   model already reads (renovation, rfRefurbCost, rfUpgradeCost) and, for
   an option, the weakest kind as its basis, so no model reads the lines
   and every figure of a deal with none is what it was. A single figure
   entered without lines stays valid: it reads as one line — Yours for the
   renovation (the sample's own, untouched, Illustrative), its basis's kind
   for an option. No supplier is attached, named, asked for or kept. The
   lines are kept with the property (a saved property's deal); like a
   comparable's id list they do not travel in the address — its total and
   basis do. */
const COST_LINE_KINDS = {
  quoted:      { id:'quoted',      label:'Quoted',      badge:'quoted',      note:'a written quote you were given', option:'Quoted — a written quote' },
  estimate:    { id:'estimate',    label:'Estimate',    badge:'yours',       note:'your own estimate', option:'Estimate — your own' },
  placeholder: { id:'placeholder', label:'Placeholder', badge:'placeholder', note:'a figure put in to see the arithmetic', option:'Placeholder' },
};
const COST_LINE_KIND_IDS = Object.keys(COST_LINE_KINDS);
/* RF_BASES's three and the kinds, both ways. */
const RF_BASIS_OF_KIND = { quoted:'quoted', estimate:'yours', placeholder:'placeholder' };
const KIND_OF_RF_BASIS = { quoted:'quoted', yours:'estimate', placeholder:'placeholder' };
const COST_TARGETS = {
  renovation: { id:'renovation', lines:'renovationLines', cost:'renovation', basis:null, label:'Renovation and furnishing', item:'Renovation and furnishing' },
  refurb:     { id:'refurb', lines:'rfRefurbLines', cost:'rfRefurbCost', basis:'rfRefurbBasis', label:'Refurbish', item:'Cost of the works' },
  upgrade:    { id:'upgrade', lines:'rfUpgradeLines', cost:'rfUpgradeCost', basis:'rfUpgradeBasis', label:'Upgrade', item:'Cost of the works' },
};
const COST_LINE_KEYS = Object.values(COST_TARGETS).map(t => t.lines);
const costTargetOfKey = (k) => Object.values(COST_TARGETS).find(t => t.lines === k) || null;
const COST_TEXT_MAX = { item: 80, source: 120, includes: 200, excludes: 200 };
const COST_AMOUNT_MAX = 100000000;
const COST_DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/* A calendar date as written, or null: 2026-02-30 is not one. */
const costDateOk = (s) => { const m = COST_DATE.exec(String(s || '')); if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return t.getUTCMonth() === +m[2] - 1 && +m[1] >= 1990 && +m[1] <= 2100; };
const costText = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/* Why a line cannot be kept, or null: each field to its own rule, nothing
   guessed — an amount is a number of ringgit above nought to the sen, a
   quote names its source and its date. */
function costLineFault(x) {
  if (!isRecord(x)) return 'it is not a line';
  const item = costText(x.item);
  if (!item) return 'it names no item';
  for (const [k, max] of Object.entries(COST_TEXT_MAX)) {
    if (x[k] != null && typeof x[k] !== 'string') return `its ${k} is not text`;
    if (costText(x[k]).length > max) return `its ${k} is longer than ${max} characters`;
    if (/[\u0000-\u001f\u007f]/.test(String(x[k] ?? '').replace(/[\t\r\n]/g, ' '))) return `its ${k} holds a control character`;
  }
  if (typeof x.amount !== 'number' || !Number.isFinite(x.amount)) return 'its amount is not a number';
  if (!(x.amount > 0)) return 'its amount is not above nought';
  if (x.amount > COST_AMOUNT_MAX) return `its amount is over RM${COST_AMOUNT_MAX.toLocaleString('en-GB')}`;
  if (Math.abs(Math.round(x.amount * 100) - x.amount * 100) > 1e-6) return 'its amount has more than two decimal places';
  if (!COST_LINE_KIND_IDS.includes(x.kind)) return 'its kind is not Quoted, Estimate or Placeholder';
  const date = costText(x.date);
  if (date && !costDateOk(date)) return `its date “${date.slice(0, 20)}” is not a date written YYYY-MM-DD`;
  /* A quote names its source and its date — except the single figure a
     reader entered as a quotation before lines existed (legacy), kept as
     the quote it was, its missing source said wherever it is listed. */
  if (x.kind === 'quoted' && !costText(x.source) && x.legacy !== true) return 'it is a quote with no source: say where the quote came from';
  if (x.kind === 'quoted' && !date && x.legacy !== true) return 'it is a quote with no date: enter the date on the quote';
  return null;
}
/* A line as it is kept: its fields, trimmed, and its id; where it was
   imported from (the file's name, the format's version, the row), kept. */
function costLineOf(x, { id = null } = {}) {
  if (costLineFault(x)) return null;
  const out = { id: typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : (id || `cl-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`),
    item: costText(x.item), amount: Math.round(x.amount * 100) / 100, kind: x.kind,
    source: costText(x.source), date: costText(x.date), includes: costText(x.includes), excludes: costText(x.excludes) };
  if (x.legacy === true && x.kind === 'quoted' && !(out.source && out.date)) out.legacy = true;
  if (isRecord(x.from) && typeof x.from.file === 'string') out.from = { file: costText(x.from.file).slice(0, 120), version: Number(x.from.version) || 1, row: Number(x.from.row) || null };
  return out;
}
const costLinesClean = (xs) => (Array.isArray(xs) ? xs.map(x => costLineOf(x)).filter(Boolean) : []);
/* The same line, whatever its id: what a duplicate import is found by. */
const costLineFingerprint = (x) => JSON.stringify([costText(x.item).toLowerCase(), Math.round(Number(x.amount) * 100), x.kind,
  costText(x.source).toLowerCase(), costText(x.date), costText(x.includes).toLowerCase(), costText(x.excludes).toLowerCase()]);
/* Of the kinds present, the weakest, by its badge's place in KIND_ORDER. */
const costWeakestKind = (kinds) => COST_LINE_KIND_IDS.slice().sort((a, b) => KIND_ORDER.indexOf(COST_LINE_KINDS[a].badge) - KIND_ORDER.indexOf(COST_LINE_KINDS[b].badge))
  .find(k => kinds.includes(k)) || null;
/* The lines a target holds: its own, or the single figure entered without
   lines, read as one line (implicit) — none where nothing is entered. */
function costLinesOf(d, target) {
  const t = COST_TARGETS[target];
  if (!t || !d) return [];
  /* The lines explain the figure only while they add up to it: a figure
     moved since — a slider in the Lab, an address — is the figure, read
     as one line, and the lines kept no longer describe it. */
  const own = costLinesClean(d[t.lines]);
  if (own.length && isNum(d[t.cost]) && Math.abs(costLinesSummary(own).total - d[t.cost]) < 0.005) return own;
  const v = d[t.cost];
  if (!isNum(v) || !(v > 0)) return [];
  const sample = !t.basis && !isTouched(d, t.cost);
  return [{ id: 'implicit', item: t.item, amount: v, kind: t.basis ? KIND_OF_RF_BASIS[d[t.basis]] || 'estimate' : 'estimate',
    source: '', date: '', includes: '', excludes: '', implicit: true, sample }];
}
const costLinesExplicit = (d, target) => { const xs = costLinesOf(d, target); return xs.length > 0 && !xs[0].implicit; };
/* A total of lines: the sum to the sen, the weakest line's badge (the
   sample's untouched figure Illustrative), what each kind comes to and how
   much rests on estimates — the Estimate and Placeholder lines. */
function costLinesSummary(lines) {
  const xs = Array.isArray(lines) ? lines : [];
  const by = Object.fromEntries(COST_LINE_KIND_IDS.map(k => [k, 0]));
  let total = 0;
  for (const x of xs) { by[x.kind] = (by[x.kind] || 0) + x.amount; total += x.amount; }
  total = Math.round(total * 100) / 100;
  const weakest = costWeakestKind(xs.map(x => x.kind));
  const kind = !xs.length ? 'unavailable' : xs.some(x => x.sample) ? 'illustrative' : COST_LINE_KINDS[weakest].badge;
  const onEstimates = Math.round((by.estimate + by.placeholder) * 100) / 100;
  return { n: xs.length, total, by, weakest, kind, onEstimates, implicit: xs.length === 1 && !!xs[0].implicit, sample: xs.some(x => x.sample) };
}
/* "RM4,500 of it rests on estimates: RM2,000 your own, RM2,500 placeholders"
   — or that none does. `money`: the format of the place it is said. */
function costEstimateWords(s, money = (v) => fmtAmount(v, 'MYR')) {
  if (!s || !s.n) return 'No cost entered.';
  if (s.sample) return 'The calculator’s sample figure, not yours: replace it, or itemise it as lines with sources.';
  if (!(s.onEstimates > 0)) return `None of it rests on estimates: ${s.n === 1 ? 'the line is a written quote' : `all ${s.n} lines are written quotes`}.`;
  const parts = [s.by.estimate > 0 ? `${money(s.by.estimate)} your own` : null, s.by.placeholder > 0 ? `${money(s.by.placeholder)} placeholder${s.by.placeholder === s.onEstimates && s.n > 1 ? 's' : ''}` : null].filter(Boolean);
  return `${money(s.onEstimates)} of ${money(s.total)} rests on estimates: ${parts.join(', ')}.`;
}
/* The one way lines are written to a deal: the lines kept, their total
   the target's figure and, for an option, the weakest kind its basis. No
   lines left: the option's cost is not entered (Unavailable); the
   renovation is nought. Returns whether the deal changed. */
function setCostLines(d, target, lines) {
  const t = COST_TARGETS[target];
  if (!d || !t) return false;
  const before = JSON.stringify([d[t.lines] ?? null, d[t.cost] ?? null, t.basis ? d[t.basis] ?? null : null]);
  const clean = costLinesClean(lines);
  if (!clean.length) {
    delete d[t.lines];
    if (t.basis) { delete d[t.cost]; delete d[t.basis]; } else d[t.cost] = 0;
  } else {
    const s = costLinesSummary(clean);
    d[t.lines] = clean;
    d[t.cost] = s.total;
    if (t.basis) d[t.basis] = RF_BASIS_OF_KIND[s.weakest];
  }
  return JSON.stringify([d[t.lines] ?? null, d[t.cost] ?? null, t.basis ? d[t.basis] ?? null : null]) !== before;
}
/* The arrears a Proclamation may pass on, for this deal's class. */
const auctionArrearsFor =(d) => (propertyClassOf(d) === 'land' ? AUCTION_ARREARS.filter(([k]) => k !== 'arrearsMaintenance') : AUCTION_ARREARS);

/* THE DEVELOPER PREMIUM MODEL'S SOURCES (P4). This tool's places are in
   Sarawak, where a licensed developer's sale is made on the forms Sarawak
   prescribes — the Housing Development (Control and Licensing) Regulations,
   2014, made under the Housing Development (Control and Licensing)
   Ordinance, 2013 [Cap. 69] — not on Peninsular Malaysia's Schedules G and
   H under the Housing Development (Control and Licensing) Act 1966, which
   does not extend to Sarawak. Read from the gazetted text (Swk. L.N. 105,
   the Sarawak Government Gazette Part II, 28 October 2014, as Sarawak
   LawNet serves it): an amendment since, or the SPA in front of the
   reader, is what binds — the reader checks theirs. */
const NEWDEV_SOURCE = {
  title: 'The Housing Development (Control and Licensing) Regulations, 2014 (Swk. L.N. 105), Sarawak Government Gazette Part II, 28 October 2014 — made under the Housing Development (Control and Licensing) Ordinance, 2013 [Cap. 69]',
  url: 'https://lawnet.sarawak.gov.my/lawnet_file/Subsidiary/SUB_33_105I.pdf',
};
/* THE DEFECT LIABILITY PERIOD, as the prescribed agreements state it: a
   feature of the route, never a figure in any sum. Form B (land and
   building), clause 22, and Form C (subdivided building), clause 28:
   defects, shrinkage or other faults that become apparent within eighteen
   calendar months after vacant possession, due to defective workmanship or
   materials or to building otherwise than to the approved plans, are
   repaired and made good by the developer at its own cost within fourteen
   days of the purchaser's written notice; if not, the purchaser may
   recover the cost, including from the sum the developer's advocates hold
   as stakeholder. */
const NEWDEV_DLP = {
  months: 18, days: 14,
  words: 'Defect liability: defects, shrinkage or other faults that appear within 18 calendar months of vacant possession, from defective workmanship or materials or from building otherwise than to the approved plans, are the developer’s to repair at its own cost within 14 days of your written notice — or you may recover the cost, including from the sum its advocates hold as stakeholder.',
  cite: 'Sarawak’s prescribed sale and purchase agreements: Form B (land and building), clause 22, and Form C (subdivided building), clause 28, Housing Development (Control and Licensing) Regulations, 2014.',
};
/* THE STAGE PERCENTAGES SARAWAK PRESCRIBES — a TEMPLATE the reader may
   apply, labelled and cited, never a default: until a schedule is entered
   or a template applied, interest during construction is Unavailable. The
   Third Schedule (Clause 3(1)), "Schedule of payment of purchase price", of
   each form; Form B's Part D (sub-divided building) has Form C's
   percentages. Each stage is billed within fourteen days of the developer's
   written notice of its completion; when that is, the reader enters. */
const NEWDEV_TEMPLATES = {
  'swk-c': { id: 'swk-c', label: 'Subdivided building (strata) — Form C', form: 'Form C, Third Schedule', stages: [
    [10, 'On signing the agreement'], [15, 'Foundation works'], [20, 'Reinforced concrete framework and floor slab of the parcel'],
    [20, 'The walls of the parcel with door and window frames in position'],
    [10, 'Roofing/ceiling, electrical conduit, plumbing, gas piping and internal telephone trunking'], [10, 'Internal plastering of the parcel'],
    [5, 'External plastering and painting of the building'], [5, 'Painting of the building'],
    [2.5, 'The issuance of the occupation permit'], [2.5, 'The issuance of the subsidiary title']] },
  'swk-b1': { id: 'swk-b1', label: 'Land and building, single storey — Form B, Part A', form: 'Form B, Third Schedule, Part A', stages: [
    [10, 'On signing the agreement'], [15, 'Foundation works'], [20, 'Reinforced concrete framework with walls in position'], [5, 'Roofing'],
    [10, 'Internal plastering, electrical conduits and plumbing'], [10, 'External plastering'],
    [10, 'Ceiling, doors and windows including glazing, soil drainage and septic tank'], [10, 'Driveway, apron, perimeter drain, fencing and gate'],
    [5, 'Painting and physical completion'], [2.5, 'The issuance of the occupation permit'], [2.5, 'The issuance of the land title']] },
  'swk-b2': { id: 'swk-b2', label: 'Land and building, double storey — Form B, Part B', form: 'Form B, Third Schedule, Part B', stages: [
    [10, 'On signing the agreement'], [15, 'Foundation works'], [15, 'Ground floor slab, ground floor columns'],
    [5, 'First floor slab, roof beam and walls in position'], [5, 'Wall position'], [5, 'Upper roofing'], [7.5, 'Roofing'],
    [7.5, 'Internal plastering, electrical conduits and plumbing'], [7.5, 'External plastering'],
    [7.5, 'Ceiling, doors and windows including glazing, soil drainage, septic tank and lower roofing'],
    [5, 'Driveway, apron, perimeter drain, fencing and gate'], [5, 'Painting and physical completion'],
    [2.5, 'The issuance of the occupation permit'], [2.5, 'The issuance of the land title']] },
  'swk-b3': { id: 'swk-b3', label: 'Land and building, three storey — Form B, Part C', form: 'Form B, Third Schedule, Part C', stages: [
    [10, 'On signing the agreement'], [15, 'Foundation works'], [15, 'Ground floor slab, ground floor columns'], [20, 'First floor slab, first floor column'],
    [5, 'Second floor slab, roof beam and walls in position'], [5, 'Roofing'], [5, 'Internal plastering'], [5, 'External plastering and painting'],
    [5, 'Ceiling, doors and windows including glazing, soil drainage, septic tank and lower roofing'],
    [5, 'Driveway, apron, perimeter drain, fencing and gate'], [5, 'Painting and physical completion'],
    [2.5, 'The issuance of the occupation permit'], [2.5, 'The issuance of the land title']] },
};
const NEWDEV_TEMPLATE_IDS = Object.keys(NEWDEV_TEMPLATES);
/* A schedule, as the deal holds it: "pct@month" a stage, in the order
   billed, the month the months after signing (blank until entered) —
   "10@0,15@6,20@". At most 20 stages, each 0–100%, to two decimals. */
const NEWDEV_STAGE = /^(\d{1,3}(?:\.\d{1,2})?)@(\d{0,3})$/;
function parseNdSchedule(raw) {
  const parts = String(raw ?? '').split(',');
  if (!String(raw ?? '').length || parts.length > 20) return null;
  const out = [];
  for (const p of parts) {
    const m = NEWDEV_STAGE.exec(p);
    if (!m || Number(m[1]) > 100) return null;
    out.push({ pct: Number(m[1]), month: m[2] === '' ? null : Number(m[2]) });
  }
  return out;
}
const ndScheduleText = (stages) => stages.map(s => `${+Number(s.pct).toFixed(2)}@${s.month == null ? '' : s.month}`).join(',');
/* The template a schedule's percentages are, stage for stage, if any. */
const ndTemplateOf = (stages) => (Array.isArray(stages) && stages.length
  ? NEWDEV_TEMPLATE_IDS.map(id => NEWDEV_TEMPLATES[id]).find(t => t.stages.length === stages.length && t.stages.every(([p], i) => p === stages[i].pct)) || null
  : null);
/* A month, as an <input type="month"> gives it: "2026-10". */
const ND_MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ndMonthIndex = (s) => { const m = ND_MONTH.exec(String(s || '')); return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null; };
const ndMonthWords = (s) => { const i = ndMonthIndex(s); return i == null ? 'not entered' : new Date(Date.UTC(Math.floor(i / 12), i % 12, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const ansMonth = (raw) => (ND_MONTH.test(String(raw)) && Number(String(raw).slice(0, 4)) >= 1990 && Number(String(raw).slice(0, 4)) <= 2100 ? String(raw) : undefined);
const ansDate = (raw) => (/^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/.test(String(raw)) ? String(raw) : undefined);
/* Where a typed comparable came from: a document or a web page's address,
   in at most 120 characters, and none of the address's own separators. */
const ansSource = (raw) => { const s = String(raw).trim(); return s && s.length <= 120 && !/[~<>"`\\]/.test(s) ? s : undefined; };
const ansSchedule = (raw) => (parseNdSchedule(raw) ? ndScheduleText(parseNdSchedule(raw)) : undefined);
const ansEnum = (ids) => (raw) => (ids.includes(raw) ? raw : undefined);
const ansSum = (raw) => (/^\d+(\.\d+)?$/.test(String(raw)) ? Number(raw) : undefined);
const ansSigned = (raw) => (/^-?\d+(\.\d+)?$/.test(String(raw)) ? Number(raw) : undefined);
const ansPct = (raw) => { const v = ansSum(raw); return v !== undefined && v <= 100 ? v : undefined; };
const ansDays = (raw) => (/^\d{1,4}$/.test(String(raw)) ? Number(raw) : undefined);
/* The checks ticked, in the checklist's own order and words — the auction's
   six, or the new development's show-unit questions. */
const ansChecksOf = (all) => (raw) => {
  const ids = String(raw).split(',').filter(Boolean);
  return ids.length && ids.every(id => all.includes(id)) ? all.filter(id => ids.includes(id)) : undefined;
};
const ansChecks = ansChecksOf(AUCTION_CHECK_IDS);
const DEAL_ANSWER_FIELDS = {
  /* Subsale is the absence of the key, so the address never carries it. */
  route: ansEnum(PROPERTY_ROUTE_IDS.filter(r => r !== DEFAULT_PROPERTY_ROUTE)),
  commercialSubtype: ansEnum(COMMERCIAL_SUBTYPE_IDS),
  objective: ansEnum(PROPERTY_OBJECTIVE_IDS),
  askingPrice: ansSum,
  tenancy: ansEnum(Object.keys(SUBSALE_TENANCY)),
  tenancyRent: ansSum,
  condition: ansEnum(Object.keys(SUBSALE_CONDITION)),
  buildingAge: ansSum,
  chargesToBuyer: ansSum,
  targetKind: ansEnum(PRICE_TARGET_KINDS),
  targetValue: ansSigned,
  /* The auction risk mode (P3): the Proclamation's terms, the reader's
     comparables and estimates, and the checks ticked. */
  reservePrice: ansSum,
  auctionComp1: ansSum, auctionComp2: ansSum, auctionComp3: ansSum,
  arrearsMaintenance: ansSum, arrearsQuitRent: ansSum, arrearsAssessment: ansSum, arrearsUtilities: ansSum,
  auctionRepairs: ansSum, possessionCost: ansSum, possessionMonths: ansSum, auctionLegal: ansSum,
  auctionDepositPct: ansPct, auctionDepositOf: ansEnum(Object.keys(AUCTION_DEPOSIT_OF)), auctionBalanceDays: ansDays,
  auctionBuffer: ansSum, auctionHoldMonths: ansSum,
  auctionChecks: ansChecks,
  /* The bid ceiling (the validation pass, audit #4): what the ceiling is,
     and its figure — ringgit for a cost, per cent for a margin. */
  auctionCapKind: ansEnum(Object.keys(AUCTION_CAP_KINDS)), auctionCapValue: ansSum,
  /* The developer premium model (P4): a completed comparable typed, with
     where it came from and its date; the SPA month and the month of vacant
     possession; the reader's schedule of progressive drawdown; and what
     the developer gives back. */
  ndCompPrice: ansSum, ndCompSource: ansSource, ndCompDate: ansDate,
  ndSpaMonth: ansMonth, ndVpMonth: ansMonth,
  ndSchedule: ansSchedule,
  ndRebates: ansSum,
  /* The reader's lawyer's quote for the purchase legal fees on a developer
     purchase (the fee rulebook 1.3.0): in place of the rulebook's line, as
     the auction's quote is. */
  ndLegal: ansSum,
  /* Completion delay (the validation pass, audit #4): whole months past
     the expected vacant possession — it extends the construction interest
     and moves the first month of rent. Not entered, no delay. */
  ndDelayMonths: ansDays,
  /* The show-unit questions found out (the owner, 27 Nov 2026). */
  ndChecks: ansChecksOf(ND_CHECK_IDS),
  /* The commercial models (P5): the asking rent for this unit; the lease —
     its expiry month, the escalation and the deposit as the tenancy states
     them, the fit-out a re-let would need; and the unit as the reader
     recorded it — the current tenant and their business, the frontage,
     corner or intermediate, the floor, parking and loading. */
  cmAskingRent: ansSum,
  cmLeaseExpiry: ansMonth, cmEscalation: ansSource, cmDeposit: ansSum, cmFitOut: ansSum,
  cmTenant: ansSource, cmBusiness: ansSource,
  cmFrontage: ansSum, cmPosition: ansEnum(Object.keys(CM_POSITIONS)), cmFloor: ansSource, cmParking: ansSource,
  /* The tenancy's rent-free months still to run, from now, and the service
     charge it has the tenant pay the owner, a month (the validation pass,
     audit #4): the reader's, from the tenancy; each changes the contract
     rent's cash flow and the effective yield. Not entered, none. */
  cmRentFreeMonths: ansDays, cmServiceCharge: ansSum,
  /* Refurbish or not (the owner's approval of 10 Oct 2026; refurbModel,
     75-property-grade.js): each option's figures are the reader's — the
     works' cost, the rent it adds a month, the months without rent while
     they run, and where the cost came from — and the sale's: the price
     they assume, the settlement figure, where each came from. No supplier
     is named, asked for or kept. */
  rfRefurbCost: ansSum, rfRefurbUplift: ansSum, rfRefurbVoid: ansDays, rfRefurbBasis: ansEnum(Object.keys(RF_BASES)),
  rfUpgradeCost: ansSum, rfUpgradeUplift: ansSum, rfUpgradeVoid: ansDays, rfUpgradeBasis: ansEnum(Object.keys(RF_BASES)),
  rfSalePrice: ansSum, rfSaleBasis: ansEnum(Object.keys(RF_BASES)), rfSettlement: ansSum, rfSettlementBasis: ansEnum(Object.keys(RF_BASES)),
  /* Mortgage protection, optional and off by default (the fee rulebook
     1.1.0): 'included' carries it in the cash required at the rulebook's
     estimate until a quote replaces it. Absent is out. */
  mortgageProtection: ansEnum(['included']),
};
const DEAL_ANSWER_KEYS = Object.keys(DEAL_ANSWER_FIELDS);
/* The one way an answer is written to a deal: the default is the key's
   absence (subsale, no subtype, no objective, nothing entered), so
   answering "Subsale" after "Auction" leaves the deal exactly as it was
   before either. The comparables a deal names are a list of register ids.
   Returns whether the deal changed. */
function setDealAnswer(d, k, v) {
  if (!d) return false;
  /* Cost lines (QT-03): through their own writer, which keeps the
     option's figure and basis with them. */
  if (COST_LINE_KEYS.includes(k)) return setCostLines(d, costTargetOfKey(k).id, v);
  let next;
  if (k === 'comparableIds' || k === 'rentComparableIds') next = Array.isArray(v) && v.length ? [...new Set(v.map(String))] : undefined;
  else if (Object.hasOwn(DEAL_ANSWER_FIELDS, k)) next = v == null || v === '' ? undefined : DEAL_ANSWER_FIELDS[k](String(v));
  else return false;
  const had = d[k];
  if (next === undefined) { if (!Object.hasOwn(d, k)) return false; delete d[k]; return had !== undefined; }
  if (pmCanonSafe(had) === pmCanonSafe(next)) return false;
  d[k] = next;
  return true;
}
const pmCanonSafe = (v) => JSON.stringify(v === undefined ? null : v);

function dealToParam(d) {
  const parts = [];
  for (const k of SHARE_KEYS) {
    const v = d[k], def = PROPERTY_DEFAULT_DEAL[k];
    if (v === def || v === undefined) continue;
    if (v === null) { parts.push(`${k}:null`); continue; }
    if (typeof v === 'number' && Number.isFinite(v)) parts.push(`${k}:${v}`);
    else if (typeof v === 'boolean') parts.push(`${k}:${v}`);
    else if (typeof v === 'string' && SHARE_STR.test(v)) parts.push(`${k}:${encodeURIComponent(v)}`);
  }
  /* The decision layer's answers, only those given and only in their own
     words (DEAL_ANSWER_FIELDS). */
  for (const k of DEAL_ANSWER_KEYS) {
    const v = d[k];
    if (v == null || v === '' || DEAL_ANSWER_FIELDS[k](String(v)) === undefined) continue;
    parts.push(`${k}:${encodeURIComponent(String(v))}`);
  }
  for (const [k, v] of Object.entries(d.evidence || {})) {
    if (v && v !== PROPERTY_DEFAULT_DEAL.evidence[k] && SHARE_STR.test(String(v))) parts.push(`evidence.${k}:${encodeURIComponent(v)}`);
  }
  /* The checklist travels too. Its answers move the grade, the financeability
     score and the risk flags, so a link without them showed the recipient a
     different verdict on the same figures. */
  for (const c of SARAWAK_CHECKS) {
    const a = d.checks?.[c.id], ev = d.checkEvidence?.[c.id];
    if (CHECK_ANSWERS.includes(a)) parts.push(`check.${c.id}:${a}`);
    if (ev && EVIDENCE.some(e => e.id === ev)) parts.push(`checkev.${c.id}:${ev}`);
  }
  const touched = Object.entries(d.touched || {}).filter(([, on]) => on).map(([k]) => k).filter(k => SHARE_KEYS.includes(k));
  if (touched.length) parts.push(`touched:${touched.join(',')}`);
  return parts.join('~');
}

/* Applies a `d=` value to the deal; returns true if anything changed. */
function applyDealParam(d, str) {
  if (!str) return false;
  let changed = false;
  for (const part of String(str).split('~')) {
    const i = part.indexOf(':');
    if (i < 1) continue;
    const k = part.slice(0, i);
    /* A truncated or hand-edited link can carry a bad escape; it used to
       throw out of the render and leave the page blank. Skip the part. */
    let raw;
    try { raw = decodeURIComponent(part.slice(i + 1)); } catch { continue; }
    if (k === 'touched') {
      d.touched = d.touched || {};
      raw.split(',').filter(x => SHARE_KEYS.includes(x)).forEach(x => { if (!d.touched[x]) { d.touched[x] = true; changed = true; } });
      continue;
    }
    if (k.startsWith('evidence.')) {
      const ek = k.slice(9);
      /* Evidence is graded for the deal's own fields, and only those. */
      if (!(Object.prototype.hasOwnProperty.call(PROPERTY_DEFAULT_DEAL, ek) || DEAL_ANSWER_KEYS.includes(ek)) || !SHARE_STR.test(raw) || !EVIDENCE.some(e => e.id === raw)) continue;
      d.evidence = d.evidence || {};
      if (d.evidence[ek] !== raw) { d.evidence[ek] = raw; changed = true; }
      continue;
    }
    /* A checklist answer, and how it was established — only for questions
       the checklist asks, and only in its own three answers and the evidence
       vocabulary. */
    if (k.startsWith('check.') || k.startsWith('checkev.')) {
      const ev = k.startsWith('checkev.');
      const id = k.slice(ev ? 8 : 6);
      if (!SARAWAK_CHECKS.some(c => c.id === id)) continue;
      if (ev ? !EVIDENCE.some(e => e.id === raw) : !CHECK_ANSWERS.includes(raw)) continue;
      const bag = ev ? 'checkEvidence' : 'checks';
      d[bag] = { ...(d[bag] || {}) };
      if (d[bag][id] !== raw) { d[bag][id] = raw; changed = true; }
      continue;
    }
    /* An answer of the decision layer, in its own words or not at all. */
    if (Object.hasOwn(DEAL_ANSWER_FIELDS, k)) {
      if (DEAL_ANSWER_FIELDS[k](raw) === undefined) continue;
      if (setDealAnswer(d, k, raw)) changed = true;
      continue;
    }
    if (!SHARE_KEYS.includes(k)) continue;
    const def = PROPERTY_DEFAULT_DEAL[k];
    let v;
    /* Null is a value only for a field whose default is null — a quote not
       given, a rate not stated. For a figure the model needs, such as the
       price or the rent, null has no meaning the model can use, and it used
       to be read as nought: a free property. */
    if (raw === 'null') { if (def !== null) continue; v = null; }
    /* A number is digits as written — not '' (which Number reads as 0), not
       '0x10', not ' 12 ', not '1e3'. */
    else if ((typeof def === 'number' || def === null) && /^-?\d+(\.\d+)?$/.test(raw)) v = Number(raw);
    else if (typeof def === 'number') continue;
    else if (typeof def === 'boolean') v = raw === 'true';
    else if (SHARE_STR.test(raw)) v = raw;
    else continue;
    /* A disposer category the RPGT schedule does not hold is skipped, as its
       select would refuse it (the independent challenge, 10 Nov 2026): a
       hand-edited link carried one into the deal, where the model quietly
       taxed it as a citizen. */
    if (k === 'disposerCategory' && !RPGT_CATEGORY_IDS.includes(v)) continue;
    if (k === 'holdYears') v = normHoldYears(v);
    /* A link that sets a box to a figure the box would refuse — a negative
       price, a 150% deposit — is skipped for that part, as the box refuses it. */
    else if (typeof v === 'number' && DEAL_BOX_KEYS.has(k) && dealEntryRefused(k, v)) continue;
    if (d[k] !== v) { d[k] = v; changed = true; }
  }
  return changed;
}

/* THE ADDRESS IS READ WHEN IT ARRIVES, NOT ON EVERY RENDER.
   Every render used to apply the address to the deal. The address is rewritten
   after each edit on /property/calculator, so that was harmless there — but
   /property never rewrote it, and a restored or reset deal was overwritten by
   whatever the address still said. The address now counts as new only when it
   differs from the one this page last wrote or read: a pasted link, a
   bookmark, Back to an older state.

   And a link to a deal is that deal. The link carries only the figures that
   differ from the default, so it used to be laid over whatever this browser
   held — a recipient saw the sender's changes mixed with their own. Opening a
   link now starts from the default deal, applies the link, and keeps the
   reader's previous deal to restore. */
let propertyUrlSeen = null;
/* The address and the property its entry shows: two properties with the
   same figures — a duplicate, before it is edited — have one address, and
   Back from one to the other is still an arrival. */
/* With its path: the Scenario Lab reads a linked deal too (labArrive,
   82-property-lab.js), and the same ?d= on the calculator after it is the
   calculator's own arrival, not one already seen (the Day-10 pre-audit,
   NAV-07). */
const propertyUrlKey = () => `${location.pathname}${location.search}|${(isRecord(history.state?.pm) && history.state.pm.modelId) || ""}`;
function arrivePropertyUrl() {
  if (propertyUrlKey() === propertyUrlSeen) return { changed: false };
  propertyUrlSeen = propertyUrlKey();
  const p = new URLSearchParams(location.search);
  const incoming = p.get('d');
  /* BACK TO A PROPERTY IS BACK TO THAT PROPERTY. The address carries the
     deal, not which saved property it is the working copy of, so Back from
     My properties to a calculator address rebuilt the deal as nobody's —
     "not saved as a property yet" — and its next Save listed the property a
     second time. The history entry keeps the pointer instead (syncPropertyUrl
     writes it there, never into the address a link carries): an entry this
     page wrote describes its whole deal, and returned to, it is that deal
     again, the property it was of included — changed since, the page says
     so, as for any edit. A pasted link or another page's link opens an entry
     with no pointer, and is read as it always was. */
  const was = isRecord(history.state?.pm) ? history.state.pm : null;
  if (!incoming && !was) return { changed: readPropertyUrl(State.deal) };
  /* Our own address, reloaded or returned to: nothing to apply. */
  if ((incoming || '') === dealToParam(State.deal) && (!was || (was.modelId || null) === (State.deal.modelId || null)))
    return { changed: readPropertyUrl(State.deal) };
  /* A linked deal is nobody's saved property here: it opens unsaved, and
     "Save this property" makes it one of this reader's. */
  let fresh = { ...PROPERTY_DEFAULT_DEAL, evidence: { ...PROPERTY_DEFAULT_DEAL.evidence }, checks: {}, touched: {},
    modelId: was?.modelId || null, scenarioId: (was?.modelId && was.scenarioId) || null };
  readPropertyUrl(fresh);
  /* An entry whose address is its property as saved is that property as
     saved, exactly — with what an address does not carry (a deal saved
     before a field existed, who started it) — not a copy rebuilt from the
     address and called changed. */
  if (fresh.modelId && typeof pmFind === 'function') {
    const rec = pmFind(fresh.modelId), sc = rec ? pmScenario(rec, fresh.scenarioId) : null;
    const saved = rec ? pmSavedInputs(rec, sc) : null;
    if (saved && dealToParam(saved) === dealToParam(fresh) && ['city', 'district', 'propertyType'].every(k => saved[k] === fresh[k]))
      fresh = { ...pmCopy(saved), modelId: rec.id, scenarioId: sc ? sc.id : null };
  }
  if (dealToParam(fresh) === dealToParam(State.deal) && fresh.city === State.deal.city
    && (fresh.modelId || null) === (State.deal.modelId || null)) return { changed: false };
  const previous = State.deal;
  /* Kept where Restore finds it, without writing over a deal already kept
     there that exists nowhere else (propertyKeepReplaced,
     71-property-models.js): this wrote the slot unconditionally, and a deal
     "New property" had just kept aside was lost to the next link. */
  const kept = typeof propertyKeepReplaced === 'function' ? propertyKeepReplaced(previous)
    : (store.write('dealBeforeLink', previous), { kept: true });
  State.deal = fresh;
  store.write('deal', fresh);
  return { changed: true, replaced: true, kept, back: !!was };
}
/* The kept deal comes back as the property it belonged to — it carries its
   modelId (71-property-models.js). And the deal it replaces is kept aside in
   its turn when it holds work kept nowhere else — a deal entered and never
   saved, or a property's unsaved changes — so a restore can be undone by
   restoring again: restoring used to drop whatever was on the calculator. */
function restoreDealBeforeLink() {
  const prev = store.read('dealBeforeLink', null);
  if (!prev) return false;
  const swap = typeof propertyHasUnsavedWork === 'function' && propertyHasUnsavedWork(State.deal) ? State.deal : null;
  State.deal = prev;
  store.write('deal', prev);
  store.write('dealBeforeLink', swap);
  /* The calculator's address, written only on the calculator — as saveDeal
     does. My properties restores a kept deal too, and its own address was
     given the deal's city, district and figures. */
  if (State.view === 'property') syncPropertyUrl(prev);
  return true;
}

function syncPropertyUrl(d) {
  const p = new URLSearchParams(location.search);
  p.set('city', d.city);
  if (d.district) p.set('district', slugParam(d.district)); else p.delete('district');
  if (d.propertyType) p.set('type', slugParam(d.propertyType)); else p.delete('type');
  const dp = dealToParam(d);
  if (dp) p.set('d', dp); else p.delete('d');
  const q = p.toString();
  const next = location.pathname + (q ? `?${q}` : '');
  /* Which saved property the entry shows, kept with the entry and not in the
     address: Back returns to it (arrivePropertyUrl). */
  const pm = { modelId: d.modelId || null, scenarioId: d.scenarioId || null };
  const had = history.state;
  const same = isRecord(had?.pm) && had.pm.modelId === pm.modelId && had.pm.scenarioId === pm.scenarioId;
  if (next !== location.pathname + location.search || !same) history.replaceState({ ...(isRecord(had) ? had : {}), pm }, '', next);
  /* What this page wrote is what it has seen: the next render must not read
     it back as a new arrival. */
  propertyUrlSeen = propertyUrlKey();
}

/* THE CALCULATOR'S VIEW RIDES IN ITS ADDRESS (QT-003, 14 Oct 2026):
   ?view=full, or no parameter for Quick. syncPropertyUrl keeps it, as it
   keeps every parameter it does not write. Replaced, never pushed — Back
   to an older entry would be read as a link and replace the deal — never
   stored, and with no section's hash left behind to choose Full again.
   An address this page had already read stays read: switching is not an
   arrival. */
const pcViewIsFull = () => new URLSearchParams(location.search).get('view') === 'full';
function setPropertyView(full) {
  const p = new URLSearchParams(location.search);
  if (full) p.set('view', 'full'); else p.delete('view');
  const q = p.toString();
  const seen = propertyUrlSeen === propertyUrlKey();
  history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : ''));
  if (seen) propertyUrlSeen = propertyUrlKey();
}

/* Applies a link's parameters to the deal. Returns true when something actually
   changed, so the caller can persist only on a real change. */
function readPropertyUrl(d) {
  const p = new URLSearchParams(location.search);
  let changed = false;
  const city = p.get('city');
  if (city) {
    const hit = SARAWAK_CITIES.find(c => c.id === slugParam(city));
    if (hit && d.city !== hit.id) {
      d.city = hit.id;
      d.district = hit.districts[0];
      /* A Kuching project under Sibu would be worse than no project. */
      if (!projectsForCity(hit.id).some(x => x.id === d.projectId)) d.projectId = customProjectId(hit.id);
      changed = true;
    }
  }
  const cityDef = SARAWAK_CITIES.find(c => c.id === d.city);
  const district = p.get('district');
  if (district && cityDef) {
    const hit = matchBySlug(cityDef.districts, district);
    if (hit && d.district !== hit) { d.district = hit; changed = true; }
  }
  const type = p.get('type');
  if (type) {
    const hit = matchBySlug(PROPERTY_TYPES, type);
    if (hit && d.propertyType !== hit) { d.propertyType = hit; changed = true; }
  }
  if (applyDealParam(d, p.get('d'))) changed = true;
  return changed;
}

/* THE OPTIONAL ELS DESIGN AND RENOVATION BRIEF
   ---------------------------------------------------------------------------
   The owner's Day 18 instructions, 31 Oct 2026 (briefs/README-els-referral.md,
   built now: it is copy-only and sends nothing). ELS is a separate business.
   After the results one optional panel shows a short plain-text brief the
   reader reviews, edits and copies, and links to the ELS home page. This is
   that brief, as a pure function of the deal: nothing is read from the page,
   stored, fetched or sent.

   ONLY FOUR FACTS OF THE DEAL LEAVE IT: the property type, the area the
   reader chose, whether the property is to be let or used by its owner, and
   the renovation allowance — the last only once the reader has entered it.
   Never the price, deposit, loan, rate, repayment, rent, income, cash flow,
   cash required, reserve or returns; never a name, a contact or a saved
   property's id. A sample figure never appears as an amount, and a figure the
   reader typed is said to be theirs: editing an assumption does not make it
   checked by anyone, so the brief never calls it verified, approved or
   confirmed. The link goes to ELS's own enquiry page (/contact, since the
   owner's Day 20 review, 2 Nov 2026), where the reader pastes the brief
   themselves; nothing here claims that ELS will see, prefill or receive
   anything, and the link carries no query or hash. */
const ELS_URL = 'https://els.alumax.pro/contact';
const ELS_BRIEF_ID = 'qt-property-brief/1';
const ELS_REQUIREMENTS_MAX = 1000;
const ELS_NOT_SET = {
  location: "Not set — the sample's location is not yours",
  use: 'Not set',
  renovation: "Not set: the calculator's sample figure is not a budget",
};
function elsBrief(d, requirements = '') {
  const def = PROPERTY_DEFAULT_DEAL;
  /* 1. Property type: the deal's. Chosen only when it is not the sample's. */
  const typeChosen = !!d?.propertyType && d.propertyType !== def.propertyType;
  const type = d?.propertyType ? String(d.propertyType) : 'Not set';

  /* 2. Location: the city or area the reader selected, as they selected it —
     never derived, never geocoded, never a sample project. The first district
     of a town is never named as chosen: choosing a town sets it (switching to
     Miri and back leaves Kuching's "City centre"), and the Kuching page's
     worked example sets it too. Nothing here can tell those from a pick, so a
     district counts only when it is neither the sample's nor its town's first
     (the 31 Oct 2026 review). */
  const cityDef = SARAWAK_CITIES.find(c => c.id === d?.city);
  const cityChosen = !!cityDef && d.city !== def.city;
  const districtChosen = !!cityDef && !!d.district && d.district !== def.district
    && d.district !== cityDef.districts[0];
  const locationChosen = cityChosen || districtChosen;
  const location = locationChosen
    ? `${[cityDef.name, districtChosen ? d.district : null].filter(Boolean).join(', ')} (as you entered it)`
    : ELS_NOT_SET.location;

  /* 3. Intended use, in the app's own words: the own-use objective reads its
     label ("Own use + investment"); weeks of own use on a let property read
     "Let to a tenant, with some own use"; otherwise let to a tenant. A property
     that earns no rent has no letting to name. It is the reader's choice when
     they chose the own-use objective, put in weeks of own use, or touched the
     rent; any other objective (Capital growth, Value add) says nothing of the
     use, so it does not make "Let to a tenant" theirs (the 31 Oct 2026 review). */
  const ownObjective = d?.objective === 'ownuse';
  const weeks = num0(d?.ownUseWeeks) > 0;
  const lets = propertyInputApplies(d, 'rent');
  const useChosen = ownObjective || weeks || (lets && isTouched(d, 'rent'));
  const use = ownObjective ? PROPERTY_OBJECTIVES.ownuse.label
    : lets ? (weeks ? 'Let to a tenant, with some own use' : 'Let to a tenant')
    : weeks ? 'Some own use' : ELS_NOT_SET.use;

  /* 4. Renovation allowance: the reader's figure only once they have entered
     it (isTouched alone: a legacy userStarted deal's untouched figure is still
     the sample's), and worded from its cost lines: a placeholder is said to be one, lines that
     are all written quotes are the reader's quotation and not Quantum's to
     vouch for, anything else is their own figure. Never called verified,
     approved or confirmed. The sample's figure is never shown as an amount. */
  const reno = d?.renovation;
  const renoChosen = isTouched(d, 'renovation') && isNum(reno) && reno >= 0;
  let renovation = ELS_NOT_SET.renovation;
  if (renoChosen) {
    const sum = costLinesSummary(costLinesOf(d, 'renovation'));
    const amount = fmtMoney(reno, 'MYR', 0);
    /* A placeholder anywhere is said; "from a quotation" only where every line is one. */
    renovation = sum.by.placeholder > 0
      ? `${amount}, ${sum.by.placeholder < sum.total ? 'including ' : ''}a placeholder you entered — not a budget`
      : sum.n > 0 && sum.by.quoted === sum.total
        ? `${amount}, from a quotation you entered — not verified by Quantum`
        : `${amount}, as you entered it — your own figure, not a quotation or a verified budget`;
  }

  /* 5. Their requirements, as typed: one paragraph of their own words. */
  const typed = String(requirements ?? '').replace(/\r\n?/g, '\n').trim().slice(0, ELS_REQUIREMENTS_MAX);

  /* 6. Which of the four are still the sample's. */
  const assumed = [['property type', typeChosen], ['location', locationChosen], ['intended use', useChosen], ['renovation allowance', renoChosen]]
    .filter(([, chosen]) => !chosen).map(([name]) => name);

  const lines = [
    `Quantum Tradeworks renovation brief (${ELS_BRIEF_ID})`,
    `Property type: ${type}`,
    `Location: ${location}`,
    `Intended use: ${use}`,
    `Renovation allowance: ${renovation}`,
    `Your requirements:${typed ? ` ${typed.replace(/\n/g, '\n  ')}` : ''}`,
  ];
  if (assumed.length) lines.push(`Assumptions: Assumed (the sample's): ${assumed.join(', ')}.`);
  return { text: lines.join('\n'), lines, assumed, renovationEntered: renoChosen };
}

/* CARRYING A COMPANY INTO A WORKSPACE
   ---------------------------------------------------------------------------
   The Strategy Lens grades a company and then linked to two blank workspaces,
   so the reader retyped the symbol and the plan they saved had no idea which
   research produced it.

   `from` carries the company id and is the only parameter that resolves
   anything — through companyFromSlug, which already understands -SEC ids, bare
   tickers and Bursa codes. `symbol` is readable decoration re-derived from the
   resolved record and never trusted, exactly as companyPath treats its readable
   tail. A `symbol` with no `from` prefills nothing: a plan that cannot name its
   company is not a plan, and refusing is better than half-filling one.

   NOTHING IS APPLIED WITHOUT A CLICK. The banner offers; the reader accepts. A
   workspace that silently rewrote itself from a URL would be indistinguishable
   from one the reader had filled in, which is the whole problem with prefill. */
function readWorkspaceUrl() {
  const q = new URLSearchParams(location.search);
  const from = q.get('from');
  if (!from) return null;
  const id = companyFromSlug(from);
  const row = id ? BY_ID.get(id) : null;
  if (!row) return { row: null, asked: from };
  return { row, asked: from, ticker: row.c.tk || row.c.code || row.c.id };
}

/* Offered, not applied. Returns null when there is nothing to offer. */
function workspaceLinkBanner(kind, plan, save) {
  /* NOT WHILE THE FILINGS ARE IN FLIGHT.
     The skeleton gate covers the universe views, and this banner reached past
     it: ?from=MSFT-SEC resolves through companyFromSlug, which before the load
     falls back to the illustrative MSFT and reported "Illustrative sample
     figures" for about half a second before becoming "SEC-filed statements".
     Same one-URL-two-companies mechanism, arriving through a different door.

     A source that changes after the reader has read it is worse here than
     anywhere else, because this card exists to state provenance. */
  if (realPending && new URLSearchParams(location.search).get('from')) {
    const w = el('div', { class: 'card' });
    w.append(cardHead('Checking which company this is',
      'The link names a company and the audited filings are still loading. Nothing is shown until the source is settled — a sample company and a filed one can share a ticker, and they are not the same record.'));
    return w;
  }

  const link = readWorkspaceUrl();
  if (!link) return null;

  const card = el('div', { class: 'card', style: 'border-left:3px solid var(--brand)' });
  if (!link.row) {
    card.append(cardHead('That link names a company not held here',
      `The link asked for “${link.asked}”, which is not in the universe. Nothing has been filled in — a plan that cannot name its company is not one worth saving.`));
    return card;
  }

  const c = link.row.c;
  const already = plan.sourceCompanyId === c.id;
  card.append(cardHead(already ? `Linked to ${c.name}` : `Start from ${c.name}?`,
    already
      ? `This plan records that it came from the ${c.tk || c.code} research page. Nothing below was filled in from it beyond the identity.`
      : `You arrived from the ${c.tk || c.code} research page. Only the identity would be filled in — every figure, attestation and risk input stays yours to enter.`));

  const kv = el('dl', { class: 'kv', style: 'margin-top:var(--md)' });
  const rows = kind === 'wheel'
    ? [['Symbol', c.tk || c.code], ['Market', c.mkt], ['Research source', c.real ? 'SEC-filed statements' : 'Illustrative sample figures']]
    : [['Symbol', c.tk || c.code],
       ['Venue', /^SEC\b/i.test(c.exch || '') ? 'not known — read it off your chart' : (c.exch || '—')],
       ['Quote currency', c.ccy || '—'],
       ['Research source', c.real ? 'SEC-filed statements' : 'Illustrative sample figures']];
  rows.forEach(([k, v]) => { kv.append(el('dt', {}, k)); kv.append(el('dd', {}, String(v))); });
  card.append(kv);

  if (!already) {
    card.append(el('div', { class: 'row row-wrap', style: 'gap:8px;margin-top:var(--md)' }, [
      el('button', { class: 'btn btn-primary btn-sm', onclick: () => {
        plan.symbol = c.tk || c.code || '';
        plan.sourceCompanyId = c.id;
        plan.sourceTicker = c.tk || c.code || '';
        plan.sourceLinkedAt = new Date().toISOString();
        if (kind === 'qtti') {
          plan.instrumentType = 'ordinary_share';
          /* c.exch reads "SEC filer" on a filed company — that is where the
             STATEMENTS came from, not where the share trades. Filling it in as
             a venue would put a data source in a field that means exchange, on
             the one card whose job is to say what the chart shows. Left blank
             for the reader, who can see it on their own chart. */
          plan.venue = /^SEC\b/i.test(c.exch || '') ? '' : (c.exch || '');
          plan.quoteCurrency = c.ccy || '';
        }
        /* Deliberately absent: any strike, any collateral figure, any price.
           A strike seeded from a last close would make the collateral gate —
           required cash, coverage, the MYR buffer, the whole refusal — compute
           from a number the reader never entered and might never have agreed. */
        save(); toast(`Identity filled from ${c.tk || c.code}`);
      } }, 'Fill in the identity'),
      el('a', { class: 'btn btn-ghost btn-sm', href: href(companyPath(c)),
        onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
          e.preventDefault(); navigate(companyPath(c)); } }, `Back to ${c.tk || c.code}`),
    ]));
  }
  card.append(el('p', { class: 'metaline', style: 'margin-top:10px' },
    'No price, strike, collateral or attestation is carried across. Those decide whether this workspace refuses you, and a figure you did not enter must never be one of them.'));
  return card;
}

/* ------------------------------------------------------- Sarawak checklist */
/* Questions, not verdicts. Each names who can actually answer it, because the
   honest output of a calculator on a legal or physical question is "ask this
   person", not a score.

   `adverse` is the answer that raises a risk. It is 'yes' for most questions
   and 'no' for the three that ask whether something good has been
   established. The grade and the risk flags used to treat every answer
   alike: a 'yes' to flood, single-employer demand and unsold supply scored
   the local-demand pillar 100, exactly as all-'no' did, and a 'yes' to "has
   the strata title issued" was raised as a risk. */
const CHECK_ANSWERS = ['yes', 'no', 'unknown'];
const SARAWAK_CHECKS = [
  { id:'title-restricted', adverse:'yes', q:'Is the title Native Area Land, NCR or another restricted class?',
    who:'Lawyer and the Land and Survey Department', sev:'serious',
    steps:[
      'Instruct the lawyer to conduct an official title search at the Land and Survey Department, rather than relying on what the seller or agent states the class to be.',
      'Obtain a copy of the title document and read the class from it.',
      'Confirm any endorsements, caveats, charges or restrictions in interest recorded against it.',
      'Confirm in writing that a transfer to a buyer of your status is permitted — before any deposit is paid.',
    ],
    affects:['Whether the purchase can complete at all', 'Financing', 'Resale pool'],
    why:'Transfer of restricted classes is limited by the Sarawak Land Code. If it applies, no financial model matters until it is resolved.' },
  /* Asked "how many years remain and has extension been applied for?" and
     answered yes or no, with no adverse answer — so Yes and No alike counted
     as settled and lifted local demand from 0 to 10, and a short lease with
     nothing applied for, answered No, raised nothing. It now asks whether the
     tenure has been confirmed, which the three answers can say, as the
     resale question below does. */
  { id:'lease-remaining', adverse:'no', flag:'The tenure and any remaining lease have not been confirmed',
    q:'Have you confirmed the tenure on the title — freehold, or the years of lease remaining and whether an extension has been applied for?',
    who:'Lawyer, Land and Survey Department', sev:'warning',
    why:'Short remaining leases can reduce financing availability and resale demand. Confirm applicable thresholds with the intended lender.' },
  { id:'strata-issued', adverse:'no', flag:'The strata title has not issued', q:'For an apartment: has the strata title issued, or is it still a master title?',
    who:'Lawyer, developer', sev:'warning',
    why:'A pending strata title may affect transfer, financing and transaction timing. Confirm the title status and implications with the lawyer and lender.' },
  { id:'flood', adverse:'yes', q:'Is the site in an area with a known flood history?',
    steps:[
      'Ask the Department of Irrigation and Drainage (Jabatan Pengairan dan Saliran) for flood records covering the locality.',
      'Ask the local council about past events and any drainage works planned or completed.',
      'Ask neighbours and nearby shophouses about the last three flood events and how high the water reached.',
      'Read the insurance policy: flood cover is commonly an add-on rather than part of a standard fire policy. Confirm what is actually covered and at what premium.',
      'Ask the intended lender whether flood history affects their valuation or their margin of finance.',
    ],
    affects:['Insurance cost and availability', 'Vacancy between tenancies', 'Resale time', 'Financing terms'],
    who:'Local council, neighbours, DID flood maps', sev:'serious',
    basis:'General observation. No flood record, depth or return period is held for any address in this tool.',
    why:'Flooding is widely reported in parts of Kuching, Sibu and the Rajang basin, and where it recurs it can affect insurance cost and availability, tenant retention and resale. Establish the record for this specific site.' },
  { id:'single-employer', adverse:'yes', q:'Does rental demand here depend on one employer or one industry?',
    who:'Local agents, your own observation', sev:'serious',
    basis:'General observation. This tool holds no vacancy series for any Sarawak locality.',
    why:'Locations that depend heavily on one project or one employer may see higher vacancy when contracts end. Bintulu and Miri rental demand is commonly described as tracking oil, gas and heavy industry — confirm against current occupancy locally.' },
  { id:'transient-demand', adverse:'yes', q:'Is demand driven by students, O&G rotation staff or construction workers?',
    who:'Local agents', sev:'warning',
    why:'Transient demand is real demand, but it is shorter, more seasonal and more sensitive to one contract than a family tenancy.' },
  { id:'parking', adverse:'yes', q:'Is the unit hard to rent without parking?',
    who:'Local agents', sev:'warning',
    basis:'General observation. No parking-related rental differential has been measured for any Sarawak locality.',
    why:'Limited parking may reduce tenant demand in car-dependent locations. Confirm against comparable listings, recent tenancies and local agents.' },
  { id:'supply', adverse:'yes', q:'Is there substantial unsold or newly completed supply nearby?',
    who:'Developer sales offices, NAPIC data', sev:'warning',
    basis:'General observation. This tool holds no completions or unsold-stock counts.',
    why:'Competing new stock may cap achievable rent and lengthen the void period before the market absorbs it. Check what is completing nearby over your holding period.' },
  { id:'comparables', adverse:'no', flag:'Rental comparables have not been verified', q:'Have you verified comparable rental transactions, not asking prices?',
    who:'Agents, existing tenants', sev:'serious',
    why:'The rent assumption drives every output on this page. An asking price is not a transaction.' },
  /* Asked as "how long?" and answered yes or no, which made "Yes" a risk
     flag and any answer at all a liquidity credit. It now asks whether the
     period has been established, which the three answers can say. */
  { id:'resale-time', adverse:'no', flag:'The resale period in this district is not established',
    q:'Have you established how long a resale would realistically take in this district?',
    who:'Local agents', sev:'warning',
    basis:'General observation. No time-on-market series is held for any Sarawak district.',
    why:'Secondary markets outside the main centres are commonly reported as slower to transact. Whatever that period turns out to be, its carrying cost falls on you — the exit assumption below sets it explicitly.' },
];

/* ==========================================================================
   THE FEE RULEBOOK — Malaysian acquisition costs, as a versioned rule set

   Section 46 of the migration specification: every rate, threshold and fee
   carries an effective date and a review owner. Section 29.4: fee tables are
   versioned by effective date and transaction type, and one legal-fee number
   cannot serve developer/HDA, secondary-market, auction and commercial cases.
   The owner's property track (8 Oct 2026): a verified, versioned rulebook —
   every line says what it rests on, and where it comes from.

   THE RULE THAT MAKES THIS SAFE

   An unfilled line returns null, never zero. A fee table that quietly returns
   zero for a cost nobody has entered understates the cash a buyer needs on
   completion day, which is the single most damaging thing this calculator could
   get wrong — and it would do it silently, because zero looks like an answer.
   Every consumer of this registry must handle null by showing the line as unset
   rather than by adding nothing to a total.

   FOUR PROVENANCES, AND THEY MEAN DIFFERENT THINGS (FEE_PROVENANCE)

     verified   the rule was read in an official text — a statute, a gazetted
                order or rules, the authority's own published copy — on the
                checked date, and the amount is that rule computed. Any
                assumption the computation needs (which of the rule's cases
                applies) is stated on the line (`assumes`), at every appearance.
     estimated  an approximation the tool carries so the sum runs: no official
                scale fixes it, or the one found could not be confirmed. It
                computes and it is NOT evidence.
     quote      the reader's own quotation, entered (the MRTA premium today).
     unknown    no rule could be verified for the line's jurisdiction. Such a
                line carries no amount of another jurisdiction's rule silently.

   A line charged on other lines (service tax on fees) is no better than its
   base: resolveFee takes the weakest of its own provenance and theirs.

   ON ESTIMATES, WHICH ARE THE DANGEROUS ONES

   An unset line is safe because it is visibly absent. An estimate is the
   opposite: it is plausible, it produces a total that looks finished, and a
   reader has no way to tell it from a checked figure unless the product keeps
   telling them. So every estimate is marked at every appearance (the D6
   Placeholder badge), the total states how much of it rests on unverified or
   unknown lines, and no estimate can ever be reported as verified.

   JURISDICTION. The property data is Sarawak's. Duties and service tax are
   federal; solicitors' fees are not — Peninsular Malaysia's Solicitors'
   Remuneration Order does not govern a Sarawak advocate, whose scale is the
   Advocates' Remuneration Rules made under the Advocates Ordinance (Cap.
   110). Each line names its jurisdiction, and the Peninsular scale is held
   only as a reference (FEE_TABLE.reference), applied to nothing here.

   Research, not advice: the rulebook says what the cited texts said on the
   checked date. Budgets amend them; re-check after each one (nextReviewDue).
   The sources, and what could not be verified, are written out for the owner
   in the handoff's results/fee-rulebook-sources.md as well as below.
   ========================================================================== */
const FEE_PROVENANCE = {
  verified: { word: 'Verified', note: 'Computed from the rule in an official text, read on the checked date; any case the rule leaves open is stated on the line.' },
  estimated: { word: 'Estimated', note: 'An approximation carried so the total runs — no official scale fixes it, or the one found could not be confirmed. Not a quotation.' },
  quote: { word: 'User quote', note: 'A figure you entered from a quotation you were given.' },
  unknown: { word: 'Unknown', note: 'No rule could be verified from an official source for this jurisdiction.' },
};
const FEE_TABLE = {
  id: 'my-property-fees',
  /* 0.1.0-unverified until 8 Oct 2026: two stamp-duty scales unverified and
     seven placeholder lines, RM39.6k of the sample's RM130.1k initial cash. */
  version: '1.5.0',
  /* The last check of every line together (Budget 2027). A later version
     that re-reads one line dates that line and its changelog entry, not
     this: 1.5.0 (25 Oct 2026) re-read the valuation fee alone. */
  checkedOn: '2026-10-15',
  /* The property data's state. Each line names its own jurisdiction. */
  jurisdiction: 'Sarawak',
  /* Fill the owner first. Without one, nothing below gets re-checked when a
     schedule changes, and a stale rulebook is worse than an empty one
     because it looks maintained. PENDING: no named reviewer has accepted
     responsibility for it (the owner's decision of 8 Nov 2026, QT-D26-02,
     which supersedes 15 Oct's "the owner reviews it" — a role is not a
     reviewer, and no name is invented here). Null until one accepts. Due
     again when Budget 2027's stamp duty orders are gazetted or a Finance
     Bill 2026 is tabled, and before 1 January 2027. */
  reviewOwner: null,
  reviewOwnership: 'pending',
  nextReviewDue: '2026-12-15',
  /* THE LEDGER'S FIVE KINDS (the owner's decision of 9 Oct 2026, audit
     item #2): what a line IS, said beside it wherever it is shown — the
     calculator's ledger, the Lab's evidence, the rulebook page — in this
     order. A line's kind is its category; a quotation the reader enters
     is of the 'quotation' kind whatever line it stands in (feeKindOf). */
  categories: {
    statutory: 'Statutory charges',
    professional: 'Professional fees on a published scale',
    quotation: 'Lender and other quotations',
    optional: 'Optional products',
    estimate: 'Estimates',
  },
  categoryNotes: {
    statutory: 'Set by statute or by a gazetted rule: stamp duty on the transfer, the loan and the charge, registration, and service tax.',
    professional: 'A professional’s fee on the scale the rules publish: the advocate’s fees, and the valuer’s.',
    quotation: 'A figure from a quotation you entered — a lender’s, an insurer’s or a lawyer’s. Yours to stand behind; no rule checks it.',
    optional: 'A product you may buy, and need not. Left out of the cash required until you include it or enter a quote, and listed so its absence is seen.',
    estimate: 'An approximation the rulebook carries so the total runs, where no rule fixes the amount. Replace it with a quotation.',
  },
  /* What changed, version by version: a reader of /data-sources who sees
     the figures move is owed the reason. Newest first.
     `amounts` (the 31 Oct 2026 operational audit, #4): true where the entry
     itself says a figure the tool shows can change, false where it says none
     does. model-test holds every `amounts: true` version to a row of the
     corrections log on /corrections that names its version, or its date and
     the fee rulebook. 1.0.0 is false only because its entry states no
     amount change; it replaced the unverified 0.1.0 draft. */
  changelog: [
    { version: '1.5.0', date: '2026-10-25', amounts: true,
      what: 'The valuation fee is charged on the value the valuer finds — your bank or valuer estimate, once you enter one — not on the price: the scale’s item is for a valuation on an improved-value basis, and nothing in it charges on the price. Until a valuation is entered the price stands in for it, so a deal with no valuation entered is unchanged; a valuation below the price lowers the fee, and one above it raises it. The scale’s eight bands and its RM400 minimum match the Board of Valuers’ published scale and a consolidated text of the Rules, and the Board’s Circular 3/2009 puts the current scale in force from 1 October 2009. The line stays an estimate until it is read in a gazetted copy. No rate is made up.' },
    { version: '1.4.0', date: '2026-10-15', amounts: false,
      what: 'Re-checked after Budget 2027, tabled on 9 October 2026: the speech and its tax measures annex, read in the Ministry of Finance’s English and Malay texts. No line’s rule or amount changes. The Budget proposes no change to the transfer duty scale or the loan agreement duty this tool charges (on a ringgit loan; its cap on foreign-currency loan agreements does not reach one), the charge’s stamp, service tax on legal or valuation services (its one service-tax change is elderly care, 8% to 6%), a non-citizen’s transfer duty, or gains tax on a sale. It proposes to revise the first-home exemption for sale and purchase agreements executed from 1 January 2027 to 31 December 2030: 100% on a first home priced up to RM500,000, and on one priced up to RM750,000, 100% on the first RM500,000 and 50% on the rest. That is a proposal, not law — no order had been gazetted and no Finance Bill tabled when this was read — so it is held below beside the exemption in force, applied to nothing. No rate is made up.' },
    { version: '1.3.0', date: '2026-10-13', amounts: false,
      what: 'Purchase legal fees by purchase route, read in the gazette (Swk. L.N. (F) 348 of 2022, the First Schedule’s rules 1–4 and 13). For a purchase at auction and a purchase from a developer, the Rules do not settle the purchaser’s advocate’s share by the route alone: it turns on the instruments the advocate handles — an SPA and the transfer, the SPA alone, the transfer alone — and, at auction, rule 13 prices the seller’s side and names the purchaser’s only for several lots bought under one title. So no amount changes: the line stays at rule 1’s full scale, each route says why on its page and below, and your lawyer’s quote takes its place once entered — on a new development as well as at auction now. No rate is made up.' },
    { version: '1.2.0', date: '2026-10-10', amounts: true,
      what: 'Lines whose rule differs by property class, and has not been checked for the class, are no longer charged on a commercial property or on land: they read “Unavailable — not yet checked for commercial property” (or land), and the cash required for those classes is a partial total that names them. Commercial: the loan legal fees (rule 7 prices the charge alone; a commercial financing commonly takes further security priced per instrument), the service tax charged on them, the searches and disbursements estimate and the utility and management deposits estimate, and mortgage protection at the estimate. Land: the valuation fee and its service tax (the scale’s item is for a valuation on an improved-value basis), the searches and disbursements estimate and the utility and management deposits estimate, and mortgage protection at the estimate. The transfer and loan stamp duties, the charge’s stamp, registration and the purchase legal fees stay for every class: their rules do not turn on the class (each line’s source says why). A quotation you enter stands for any class. No rate is made up for either class; residential figures are unchanged.' },
    { version: '1.1.0', date: '2026-10-09', amounts: true,
      what: 'Mortgage protection (MRTA/MLTA) is an optional line, off by default: left out of the cash required unless you include it or enter a quote, and listed as “Optional: mortgage protection” so its absence is visible — the sample’s cash required falls by its RM8,000 estimate. The ledger is split into five kinds: statutory charges, professional fees on a published scale, quotations, optional products and estimates. Registration of the transfer and the charge (RM10 an instrument, Land and Survey Department, Sarawak) and the stamp duty on the charge (one-fifth of the loan agreement’s duty, at most RM10: Item 27(b)) are verified and taken out of the disbursements estimate, which keeps the rest. The valuation fee, the searches and the firm’s disbursements, and the utility deposits stay estimates: no primary source fixing them was found.' },
    { version: '1.0.0', date: '2026-10-08', amounts: false,
      what: 'Replaced the unverified first draft: the transfer and loan agreement stamp duty, Sarawak’s advocates’ scale for the purchase and loan legal fees, and service tax verified from official texts; the valuation fee carried at the Board of Valuers’ ceiling as an estimate.' },
  ],

  lines: {
    transferStampDuty: {
      label: 'Transfer stamp duty (MOT)',
      category: 'statutory',
      basis: 'scale',
      appliesTo: 'price',
      provenance: 'verified',
      jurisdiction: 'Federal',
      /* "For every RM100 or fractional part of RM100" of the consideration or
         the market value, whichever is the greater. */
      unit: 100,
      scale: [[100000, 0.01], [400000, 0.02], [500000, 0.03], [Infinity, 0.04]],
      effectiveFrom: '2019-01-01',
      effectiveNote: 'The 4% band above RM1,000,000 was added by the Finance Act 2018 (Act 812) from 1 January 2019, and a remission order kept 3% on the RM1m–2.5m slice for instruments stamped to 30 June 2019 — both dates from secondary sources; the bands themselves are read in the official text.',
      source: { title: 'Stamp Act 1949 (Act 378), First Schedule, Item 32(a) — LHDN’s updated text as at 1 January 2024',
                url: 'https://www.hasil.gov.my/wp-content/uploads/20240101-akta-setem-1949-akta-378.pdf',
                citation: 'Act 378, First Schedule, Item 32(a)(i)–(iv)' },
      checkedOn: '2026-10-08',
      assumes: 'a buyer who is a citizen or permanent resident, on the price',
      note: 'RM1 per RM100 on the first RM100,000, RM2 to RM500,000, RM3 to RM1,000,000 and RM4 above, on the price or the market value, whichever is greater — this tool charges it on the price. A buyer who is not a citizen or permanent resident, or a foreign company, is charged otherwise (Items 32(aa) and 32(ab), held below and not applied). The Act applies throughout Malaysia, in Sarawak since 1 October 1989.',
    },
    purchaseLegal: {
      label: 'Purchase legal fees (SPA and transfer)',
      category: 'professional',
      basis: 'scale',
      appliesTo: 'price',
      provenance: 'verified',
      jurisdiction: 'Sarawak',
      scale: [[10000, 0.025], [40000, 0.01], [50000, 0.009], [200000, 0.008], [400000, 0.007],
              [500000, 0.006], [1000000, 0.0055], [3000000, 0.005], [5000000, 0.0045], [Infinity, 0.0045]],
      minimumFee: 500,
      effectiveFrom: '2023-01-01',
      source: { title: 'Advocates’ Remuneration Rules, 1988 (Swk. L.N. (F) 72/88), First Schedule, as substituted by the Advocates’ Remuneration (Amendment) Rules, 2022 (Swk. L.N. (F) 348)',
                url: 'https://lawnet.sarawak.gov.my/lawnet_file/Subsidiary/SUB_Issue%20No.%2083_L.N.%20348%20Advocates%20Rules.pdf',
                citation: 'Advocates Ordinance (Cap. 110), s. 17(c); Swk. L.N. (F) 348 of 2022, First Schedule and its rule 1' },
      checkedOn: '2026-10-08',
      assumes: 'an SPA and the memorandum of transfer: the purchaser’s advocate charges the full scale (rule 1)',
      note: 'Sarawak’s own scale, not Peninsular Malaysia’s Solicitors’ Remuneration Order. Rule 14: no discount on any fee in the Rules. Where the transaction is only an SPA, only a memorandum of transfer, a deed of assignment before title issues, or a subsale under rule 4, the purchaser’s advocate charges three-quarters of the scale (rules 2–4). Above RM10,000,000 the fee is negotiable up to 0.45% of the excess (the 2022 text says RM10,000,000 where its bands add to RM10,200,000). Scales for developer (HDA) and auction purchases are not modelled yet.',
    },
    loanLegal: {
      label: 'Loan legal fees',
      category: 'professional',
      basis: 'scale',
      appliesTo: 'loan',
      provenance: 'verified',
      jurisdiction: 'Sarawak',
      scale: [[10000, 0.025], [40000, 0.01], [50000, 0.009], [200000, 0.008], [400000, 0.007],
              [500000, 0.006], [1000000, 0.0055], [3000000, 0.005], [5000000, 0.0045], [Infinity, 0.0045]],
      minimumFee: 500,
      /* Rule 7: one advocate for the chargee and the chargor — the full
         scale as the chargee's advocate, one-quarter as the chargor's. */
      multiplier: 1.25,
      /* No loan, nothing to document: no fee, not the minimum. */
      needsBase: true,
      effectiveFrom: '2023-01-01',
      source: { title: 'Advocates’ Remuneration Rules, 1988 (Swk. L.N. (F) 72/88), First Schedule, as substituted by the Advocates’ Remuneration (Amendment) Rules, 2022 (Swk. L.N. (F) 348)',
                url: 'https://lawnet.sarawak.gov.my/lawnet_file/Subsidiary/SUB_Issue%20No.%2083_L.N.%20348%20Advocates%20Rules.pdf',
                citation: 'Swk. L.N. (F) 348 of 2022, First Schedule, rules 6–8' },
      checkedOn: '2026-10-08',
      assumes: 'one advocate acts for you and the bank: the full scale plus one-quarter on the loan (rule 7)',
      note: 'Charged on the amount of the charge — the loan — not the price. With separate advocates the bank’s charges the full scale and yours one-half (rules 6–8): one and a half times the scale where you bear both, as a letter of offer commonly requires. Rule 14: no discount.',
    },
    loanStampDuty: {
      label: 'Loan agreement stamp duty',
      category: 'statutory',
      basis: 'scale',
      appliesTo: 'loan',
      provenance: 'verified',
      jurisdiction: 'Federal',
      /* "For each RM1,000 or part thereof RM5.00". */
      unit: 1000,
      scale: [[Infinity, 0.005]],
      effectiveFrom: '2024-01-01',
      effectiveAsAt: true,
      source: { title: 'Stamp Act 1949 (Act 378), First Schedule, Item 27(a)(iii) — LHDN’s updated text as at 1 January 2024',
                url: 'https://www.hasil.gov.my/wp-content/uploads/20240101-akta-setem-1949-akta-378.pdf',
                citation: 'Act 378, First Schedule, Item 27(a)(iii) and 27(b)' },
      checkedOn: '2026-10-08',
      assumes: 'the loan agreement is the principal security, stamped on the loan',
      note: 'RM5 for each RM1,000 of the loan or part of it. The charge, as collateral security, is then stamped at one-fifth of that duty capped at RM10 (Item 27(b)) — within the disbursements line. Since 1 January 2026 a loan agreement is stamped by self-assessment (STSDS, below): the procedure changed, not the rate.',
    },
    valuationFee: {
      label: 'Valuation fee',
      category: 'professional',
      basis: 'scale',
      /* Charged on the value the valuer finds, not the price: item 3 is a
         valuation "based on an 'Improved Value' basis", and the price appears
         nowhere in it. dealModel passes the bank or valuer estimate as
         `value` once one is entered, and the price until then. */
      appliesTo: 'value',
      provenance: 'estimated',
      jurisdiction: 'Federal',
      /* Slice sizes, not bounds: they add up to the Rules' RM100,000, RM2m,
         RM7m, RM15m, RM50m, RM200m and RM500m. */
      scale: [[100000, 0.0025], [1900000, 0.002], [5000000, 1 / 600], [8000000, 0.00125], [35000000, 0.001],
              [150000000, 1 / 1500], [300000000, 0.0005], [Infinity, 0.0004]],
      minimumFee: 400,
      effectiveFrom: '2009-10-01',
      source: { title: 'Valuers, Appraisers and Estate Agents Rules 1986 (P.U.(A) 64/1986), rule 48 and the Seventh Schedule — the scale as the Board of Valuers publishes it, in force from 1 October 2009 (Board Circular 3/2009)',
                url: 'https://lpeph.gov.my/fees',
                citation: 'Act 242; P.U.(A) 64/1986, r. 48(1)–(2), Seventh Schedule item 3, as amended in 2009; Board of Valuers Circular 3/2009' },
      checkedOn: '2026-10-25',
      note: 'Carried at the scale’s ceiling: the Rules say a fee shall not be more than the scale (minimum RM400 a property), so a valuer may charge less. Charged on the value the valuer finds — your bank or valuer estimate once you enter one, the price until then. Held as an estimate: the scale matches the Board of Valuers’ published scale and a consolidated text of the Rules, but has not been read in a gazetted copy. Usually required by the lender and paid by the buyer; confirm whether the lender absorbs it. Not charged without a loan: the valuation is the lender’s, for the loan.',
      /* What the line reads on a purchase with no loan (dealModel): nought,
         and why. A behaviour of the line, not a change of its rule. */
      withoutLoan: 'Not charged without a loan: the valuation is the lender’s, for the loan.',
    },
    chargeStampDuty: {
      label: 'Stamp duty on the charge',
      category: 'statutory',
      basis: 'fractionOfFee',
      appliesTo: 'loanDuty',
      provenance: 'verified',
      jurisdiction: 'Federal',
      /* "One-fifth of the duty on the principal or security but so as not to
         exceed RM10.00" — the charge being the collateral security where the
         loan agreement is the principal one, duly stamped. */
      fraction: 0.2,
      maximum: 10,
      needsBase: true,
      effectiveFrom: '2024-01-01',
      effectiveAsAt: true,
      source: { title: 'Stamp Act 1949 (Act 378), First Schedule, Item 27(b) — LHDN’s updated text as at 1 January 2024',
                url: 'https://www.hasil.gov.my/wp-content/uploads/20240101-akta-setem-1949-akta-378.pdf',
                citation: 'Act 378, First Schedule, Item 27(b)' },
      checkedOn: '2026-10-09',
      assumes: 'the loan agreement is the principal security and the charge the collateral one',
      note: 'One-fifth of the loan agreement’s duty, at most RM10: RM10 on any loan above RM10,000. No loan, no charge, and nothing to stamp. Until 1.1.0 it sat inside the disbursements estimate.',
    },
    registration: {
      label: 'Registration of the transfer and the charge',
      category: 'statutory',
      basis: 'perInstrument',
      appliesTo: 'instruments',
      provenance: 'verified',
      jurisdiction: 'Sarawak',
      /* "RM 10 for each instrument when the land in only one document of
         title is dealt with" — a transfer, a charge (item 3). */
      perInstrument: 10,
      effectiveFrom: '2026-10-09',
      effectiveAsAt: true,
      effectiveNote: 'Item 3 as amended by Swk. L.N. 103/93; the date that amendment came into force was not found, so the rulebook dates the fee as at the Department’s published schedule, read on 9 October 2026.',
      source: { title: 'Land (Registration of Title) Rules — Fees (Registration of Title and Instruments), Land and Survey Department, Sarawak',
                url: 'https://landsurvey.sarawak.gov.my/web/subpage/webpage_view/1647',
                citation: 'Land (Registration of Title) Rules, fees item 3 (Am. Swk. L.N. 103/93)' },
      checkedOn: '2026-10-09',
      assumes: 'one document of title: the transfer, and the charge where there is a loan, each RM10',
      note: 'RM10 for each instrument dealing with land in one document of title; RM5 more for each further title an instrument deals with. Searches (RM5 a document of title) and the firm’s other disbursements are in the estimate below.',
    },
    disbursements: {
      label: 'Searches and the firm’s disbursements',
      category: 'estimate',
      basis: 'fixed',
      appliesTo: null,
      provenance: 'estimated',
      jurisdiction: 'Sarawak',
      /* RM1,200 in 1.0.0 with registration and the charge's stamp inside it:
         those RM30, now verified lines of their own, are taken out of it. */
      fixed: 1170,
      effectiveFrom: null,
      source: { title: 'An approximation — no single official schedule covers it. A land search is RM5 a document of title under the Land (Registration of Title) Rules (Land and Survey Department, Sarawak)',
                url: 'https://landsurvey.sarawak.gov.my/web/subpage/webpage_view/1647' },
      checkedOn: '2026-10-09',
      note: 'Title and other searches, land-office attendance, copies and the firm’s own disbursements. Registration and the charge’s stamp are their own lines now. Ask the acting firm for a written quotation rather than estimating.',
    },
    professionalServiceTax: {
      label: 'Service tax on legal fees',
      category: 'statutory',
      basis: 'percentOfFees',
      appliesTo: 'legalFees',
      provenance: 'verified',
      jurisdiction: 'Federal',
      percent: 8,
      effectiveFrom: '2024-03-01',
      source: { title: 'Service Tax (Rate of Tax) (Amendment) Order 2024 (P.U.(A) 64/2024); legal services taxable under the Service Tax Regulations 2018 (Customs’ Guide on Professional Services)',
                url: 'https://pub-359af8e1f79c472292a7e44ec60f3027.r2.dev/Industry%20Guides/EN/Guide%20on%20Professional%20Services%2020210921.pdf',
                citation: 'P.U.(A) 64/2024, in operation 1 March 2024; Service Tax Act 2018 (Act 807)' },
      checkedOn: '2026-10-08',
      assumes: 'it is charged on the purchase and loan legal fees, not on disbursements',
      note: '8% on the advocate’s fees for the purchase and the loan. Service tax applies in Sarawak; only Labuan, Langkawi, Tioman, Pangkor and Pulau 1 and certain special zones are outside it. The 2026 orders seen (P.U.(A) 125/2026, 337/2026) do not touch legal services. Budget 2027 proposes no change for legal or valuation services; its one service-tax change is for elderly care services (8% to 6% from 1 January 2027).',
    },
    valuationServiceTax: {
      label: 'Service tax on the valuation fee',
      category: 'statutory',
      basis: 'percentOfFees',
      appliesTo: 'valuationFee',
      provenance: 'verified',
      jurisdiction: 'Federal',
      percent: 8,
      effectiveFrom: '2024-03-01',
      source: { title: 'Service Tax (Rate of Tax) (Amendment) Order 2024 (P.U.(A) 64/2024); valuation of property a taxable professional service (Customs’ Guide on Professional Services)',
                url: 'https://pub-359af8e1f79c472292a7e44ec60f3027.r2.dev/Industry%20Guides/EN/Guide%20on%20Professional%20Services%2020210921.pdf',
                citation: 'P.U.(A) 64/2024, in operation 1 March 2024; Service Tax Act 2018 (Act 807)' },
      checkedOn: '2026-10-08',
      note: 'The rate is verified; the fee it is charged on is an estimate, so the amount is too. Not charged without a loan, as the valuation fee is not.',
      withoutLoan: 'Not charged without a loan: there is no valuation fee to charge it on.',
    },
    mortgageProtection: {
      label: 'Mortgage protection (MRTA/MLTA)',
      category: 'optional',
      basis: 'quote',
      appliesTo: null,
      provenance: 'estimated',
      jurisdiction: 'Federal',
      fixed: 8000,
      financedByDefault: false,
      /* OPTIONAL, AND OFF UNTIL THE READER SAYS OTHERWISE (the owner's
         decision of 9 Oct 2026): out of the cash required unless included
         (the deal's mortgageProtection: 'included') or quoted (mrtaPremium);
         listed as "Optional: mortgage protection" while out, so its absence
         is seen. A quote entered is a lender's or insurer's quotation, the
         D6 Quoted badge. */
      optional: true,
      optionalLabel: 'Optional: mortgage protection',
      quoteKind: 'quoted',
      effectiveFrom: null,
      source: { title: 'An insurer’s quotation, usually arranged through the lender — no rule sets it' },
      checkedOn: '2026-10-09',
      note: 'Optional cover, though a lender may ask for it. Depends on age, sum assured, tenure and product. Left out of the cash required until you include it (carried then at an RM8,000 estimate) or enter the premium you were quoted, on the financing panel. Record whether the premium is paid in cash or financed into the loan — the two produce very different completion cash.',
    },
    utilityDeposits: {
      label: 'Utility and management deposits',
      category: 'estimate',
      basis: 'fixed',
      appliesTo: null,
      provenance: 'estimated',
      jurisdiction: 'Sarawak',
      fixed: 1500,
      effectiveFrom: null,
      source: { title: 'Set by the utility providers and the management body — no rule sets it' },
      checkedOn: '2026-10-08',
      note: 'Refundable, and still cash the buyer must have on completion day.',
    },
  },

  /* WHICH LINES TURN ON THE PROPERTY'S CLASS (1.2.0; the owner's decision
     of 10 Oct 2026 on daily audit #4: "Gate them"). Kept beside the lines,
     not in them, so a residential deal's ledger is the object it was.
     For each line and each class other than residential, either:
       same  — its rule does not turn on the class; `why` says so from the
               text read, and the line is charged as for any property;
       gated — its rule (or the estimate's basis) differs by class and was
               not checked for this one: the line reads "Unavailable — not
               yet checked for commercial property" (or land), carries no
               amount, and the cash required is a partial total naming it.
     `follows`: a line charged on other lines (service tax) is gated with
     the lines it is charged on. A quotation the reader enters stands for
     any class. Nothing here is a commercial or a land rate: none is made
     up. Read on 10 Oct 2026. */
  classRules: {
    checkedOn: '2026-10-10',
    lines: {
      transferStampDuty: { commercial: 'same', land: 'same',
        why: 'Item 32(a) charges any conveyance on sale of property at one scale, whatever the property; only a buyer who is not a citizen or permanent resident is charged by class (Items 32(aa)–(ab), held in the rulebook, not applied).' },
      loanStampDuty: { commercial: 'same', land: 'same',
        why: 'Item 27(a)(iii) charges a loan agreement on the amount it secures, whatever the property.' },
      chargeStampDuty: { commercial: 'same', land: 'same',
        why: 'Item 27(b) charges the collateral security at one-fifth of the principal’s duty, at most RM10, whatever the property.' },
      registration: { commercial: 'same', land: 'same',
        why: 'The Land (Registration of Title) Rules charge each instrument by the documents of title it deals with (fees item 3), not by what stands on the land.' },
      purchaseLegal: { commercial: 'same', land: 'same',
        why: 'Sarawak’s First Schedule is one scale on the “consideration or amount secured”, and its rules 1–4 turn on the instruments — a sale and purchase agreement, the memorandum of transfer, a deed of assignment — not on the class of property (Swk. L.N. (F) 348 of 2022, read 10 October 2026).' },
      loanLegal: { commercial: 'gated', land: 'same',
        why: 'Rule 7 prices the charge as the only security. A loan on a let commercial property commonly takes further security — an assignment of its rental proceeds, and for a company forms registered with the Companies Registry — priced under rules 9 and 11 per instrument (at least RM300 each) and at RM300 a set: which a lender requires was not checked. On land the charge is the security, as rule 7 prices it.' },
      professionalServiceTax: { follows: ['purchaseLegal', 'loanLegal'],
        why: 'The rate (8%) is the same for every class; it is charged on the legal fees, so it is no better than they are.' },
      valuationFee: { commercial: 'same', land: 'gated',
        why: 'The Seventh Schedule’s item 3 — “other capital valuation … on an Improved Value basis” — does not distinguish residential from commercial property (the Board of Valuers’ fees page, read 10 October 2026). Whether that item or another prices the valuation of a bare parcel was not checked.' },
      valuationServiceTax: { follows: ['valuationFee'],
        why: 'The rate (8%) is the same for every class; it is charged on the valuation fee.' },
      disbursements: { commercial: 'gated', land: 'gated',
        why: 'The estimate was formed for a residential purchase. A commercial purchase’s searches (a company search on a corporate vendor or tenant, the tenancy) and a land dealing’s consents under the Land Code and their searches were not checked.',
        whyBy: { commercial: 'The estimate was formed for a residential purchase; a commercial purchase’s searches — a company search on a corporate vendor or tenant, the tenancy — were not checked.',
          land: 'The estimate was formed for a residential purchase; a land dealing’s consents under the Land Code and their searches were not checked.' } },
      utilityDeposits: { commercial: 'gated', land: 'gated',
        why: 'The estimate was formed for a dwelling. A commercial unit’s deposits are set on the providers’ commercial tariffs and by its management body, and a bare parcel’s connections were not checked.',
        whyBy: { commercial: 'The estimate was formed for a dwelling; a commercial unit’s deposits are set on the providers’ commercial tariffs and by its management body, and were not checked.',
          land: 'The estimate was formed for a dwelling; a bare parcel’s connections, if any, were not checked.' } },
      mortgageProtection: { commercial: 'gated', land: 'gated',
        why: 'The RM8,000 estimate was formed for a housing loan; cover for a commercial or a land loan was not checked. A premium you were quoted stands for any class.' },
    },
  },

  /* WHICH OF SARAWAK'S RULES PRICES THE PURCHASE LEGAL FEES ON EACH ROUTE
     (1.3.0; the 12 Oct 2026 audit, #3). Read in the gazette on 13 Oct 2026:
     the First Schedule of Swk. L.N. (F) 348 of 2022 and its rules. A
     route's own rule is applied only where the text decides it; where it
     does not, no amount changes — the line stays at rule 1's full scale,
     the route's page says why (feeRouteReading), and the reader's lawyer's
     quote, once entered, takes its place. Kept beside the lines, not in
     them, so every deal's ledger is the object it was. `status`:
       assumed     — the line's own assumption, unchanged since 1.0.0;
       not-decided — read, and the text does not settle it by the route. */
  routeRules: {
    checkedOn: '2026-10-13',
    line: 'purchaseLegal',
    source: { title: 'Advocates’ Remuneration (Amendment) Rules, 2022 (Swk. L.N. (F) 348), the First Schedule and its rules — Sarawak Government Gazette, Part II, 20 December 2022',
              url: 'https://lawnet.sarawak.gov.my/lawnet_file/Subsidiary/SUB_Issue%20No.%2083_L.N.%20348%20Advocates%20Rules.pdf',
              citation: 'Swk. L.N. (F) 348 of 2022, First Schedule, rules 1–5, 12, 13 and 14' },
    routes: {
      subsale: { status: 'assumed', label: 'Subsale',
        charged: 'Rule 1’s full scale on the price — the line’s own assumption: a sale and purchase agreement, and the memorandum of transfer that completes it.',
        why: 'Rule 1: where the transaction includes the sale and purchase agreement and the memorandum of transfer to complete the sale, the purchaser’s advocate charges the full scale. Where it is the agreement alone, or the transfer alone, three-quarters (rules 2 and 3).' },
      auction: { status: 'not-decided', label: 'Auction',
        charged: 'Not decided by the Rules: rule 1’s full scale on the bid stands until you enter your lawyer’s quote, which takes its place.',
        why: 'Rule 13 prices a sale by public auction for the advocate who puts the property up for sale. Its paragraph (b) names the purchaser’s advocate’s fee only where several lots under one title are bought by one purchaser with one transfer — the full scale on their aggregate price — and does not say whose is the one-half of scale it charges on each lot otherwise. Rules 1 and 2 presume a sale and purchase agreement, which an auction does not have, and rule 3 charges three-quarters for a memorandum of transfer alone. Which instrument passes title to the purchaser on a chargee’s sale under the Land Code was not read. So the purchaser’s share is not decided.' },
      newdev: { status: 'not-decided', label: 'New development',
        charged: 'Not decided by the Rules: rule 1’s full scale on the SPA price stands until you enter your lawyer’s quote, which takes its place.',
        why: 'A developer’s sale and purchase agreement is signed before the strata or individual title issues, and the memorandum of transfer follows when it does. Rule 1 charges the full scale where the transaction includes the agreement and the transfer that completes the sale; rule 2 three-quarters where it is the agreement alone; rule 3 three-quarters for the transfer alone, or for a deed of assignment before a title issues. Which applies turns on what your lawyer is engaged for and when the title issues, not on the route, so it is not decided. Rule 14 forbids any discount, a developer’s scheme included: a legal fee the developer pays for you is a rebate, entered as one.' },
    },
    /* Decided by the text, and applied to nothing here: it turns on a fact
       the tool does not ask. */
    held: [
      { rule: 'Rule 12', what: 'Where the transaction involves a housing estate of 25 units or more, one-half of the applicable scale if the consideration or amount secured is under RM100,000. Not applied: the tool does not ask how many units the estate has.' },
    ],
  },

  /* Verified rules held for reference and applied to nothing here: the
     property data is Sarawak's. */
  reference: {
    solicitorsPeninsular: {
      label: 'Solicitors’ fees, Peninsular Malaysia',
      short: 'the Peninsular Malaysia scale (SRO 2023)',
      title: 'Solicitors’ Remuneration Order 2023 (P.U.(A) 207/2023), First Schedule Table A and Third Schedule Table A',
      provenance: 'verified',
      jurisdiction: 'Peninsular Malaysia',
      scale: [[500000, 0.0125], [7000000, 0.01], [Infinity, 0.01]],
      minimumFee: 500,
      effectiveFrom: '2023-07-15',
      source: { title: 'Solicitors’ Remuneration Order 2023 (P.U.(A) 207/2023) — the gazetted text, Malaysian Bar',
                url: 'https://www.malaysianbar.org.my/cms/upload_files/document/Solicitors%20Remuneration%20Order%202023.pdf',
                citation: 'P.U.(A) 207/2023, in operation 15 July 2023; paragraph 6' },
      checkedOn: '2026-10-08',
      note: '1.25% of the first RM500,000 (minimum RM500), 1% of the next RM7,000,000, and above RM7,500,000 negotiable up to 1%. A solicitor may discount Table A fees by up to 25%. Made under the Legal Profession Act 1976, which reaches Sabah and Sarawak only as modified by order — none was found, and both states have their own scales — so it is not applied to a Sarawak property.',
    },
  },

  /* Held, and not applied by default: whether they apply turns on facts about
     the buyer this tool does not ask for. */
  notApplied: [
    { id: 'firstHome', classes: ['residential'], title: 'First-home stamp duty exemption', applied: false,
      what: '100% of the duty on the transfer (P.U.(A) 53/2021, amended by P.U.(A) 448/2025) and on the loan agreement (P.U.(A) 54/2021, amended by P.U.(A) 449/2025), for one residential unit with a market value of RM500,000 or less, bought by a Malaysian citizen who has never owned a residential property, under an SPA executed from 1 January 2021 to 31 December 2027; the loan from a listed lender. LHDN’s declaration excludes SOHO, SOFO, SOVO and serviced apartments, which the Malaysian Bar disputes. Expired: the 75% remission for RM500,001–1,000,000 (SPAs of 1 June 2022 to 31 December 2023).',
      source: { title: 'Malaysian Bar Circular No 128/2026 (16 April 2026)', url: 'https://www.malaysianbar.org.my/cms/upload_files/document/Circular%20No%20128-2026.pdf' },
      /* A budget proposal, held beside the law in force and applied to
         nothing until its order is gazetted (1.4.0). */
      proposed: { what: 'Proposed in Budget 2027 (9 October 2026; not yet law): for sale and purchase agreements executed from 1 January 2027 to 31 December 2030, 100% on the loan agreement and the transfer for a first home priced up to RM500,000; for one priced up to RM750,000, 100% on the first RM500,000 of the price and 50% on the rest. How the split applies to the loan agreement, and whether the price or the market value is tested, awaits the order or law that enacts it. Not applied.',
        source: { title: 'Budget 2027 Tax Measures, Appendix 16 (Ministry of Finance, 9 October 2026) — a proposal', url: 'https://belanjawan.mof.gov.my/pdf/belanjawan2027/ucapan/tax-measures.pdf' } } },
    { id: 'nonCitizen', classes: ['residential', 'commercial', 'land'], title: 'Transfer duty for a buyer who is not a citizen or permanent resident', applied: false,
      what: 'A flat RM8 per RM100 on residential property from 1 January 2026 (Item 32(ab), Finance Act 2025, Act 874), and RM4 per RM100 on other property from 1 January 2024 (Item 32(aa)). This tool charges Item 32(a), the scale for a citizen or permanent resident. Budget 2027 (9 October 2026) proposes no change.',
      source: { title: 'Stamp Act 1949, First Schedule, Items 32(aa)–(ab); Finance Act 2025 (Act 874)', url: 'https://www.hasil.gov.my/wp-content/uploads/20240101-akta-setem-1949-akta-378.pdf' } },
    { title: 'Stamp duty self-assessment (STSDS)', applied: false,
      what: 'A change of procedure, not of rate. LHDN phases it in: from 1 January 2026 leases and tenancies, securities (loan agreements and charges) and general stamping; from 1 January 2027 transfers of real property not needing a JPPH valuation; from 1 January 2028 every other instrument. The duty payable is unchanged; who assesses it, and when, changes.',
      source: { title: 'LHDN — Sistem Taksir Sendiri Duti Setem (STSDS)', url: 'https://www.hasil.gov.my/en/stamp-duty/sistem-taksir-sendiri-duti-setem-stsds/' } },
  ],

  /* What could not be verified, and why — said, not discovered. */
  unverified: [
    { what: 'Valuation fee', why: 'the scale matches the Board of Valuers’ published scale and a consolidated text of the Rules, and the Board’s Circular 3/2009 puts it in force from 1 October 2009, but it has not been read in a gazetted copy. Carried at that scale’s ceiling as an estimate, on the value the valuer finds.' },
    { what: 'Searches and the firm’s disbursements', why: 'no single official schedule covers the bundle: the land search (RM5 a title) is published, the firm’s own disbursements and how many searches it makes are not. Registration and the charge’s stamp, which are published, are their own verified lines since 1.1.0. Ask the acting firm for a quotation.' },
    { what: 'Mortgage protection and utility deposits', why: 'set by an insurer, the utility providers and the management body for each case; no rule fixes them. Mortgage protection is optional and left out of the cash required until you include it or enter a quote.' },
    { what: 'When the 4% transfer band took effect in practice', why: 'the remission order that kept 3% on the RM1m–2.5m slice to 30 June 2019 was found only in secondary sources, and its P.U.(A) number not confirmed. The bands in force are read in the official text.' },
    { what: 'The loan agreement duty’s start date', why: 'the rate is read in LHDN’s updated text as at 1 January 2024; when it was set was not established, so the rulebook dates it as at that text.' },
    { what: 'The 8% transfer duty for non-citizens (Act 874), and the first-home exemption’s 2025 amendment orders', why: 'read in a third-party copy of the Act and in the Malaysian Bar’s circular, not in the gazette itself. Neither is applied.' },
    { what: 'That the Solicitors’ Remuneration Order 2023 reaches only Peninsular Malaysia', why: 'inferred from the Legal Profession Act 1976, s. 2 and from Sarawak and Sabah having their own scales; no extending order was found, and its absence cannot be proven.' },
    { what: 'Sabah’s advocates’ scale', why: 'a separate Advocates’ Remuneration Rules 1988 (G.N.S. 17 of 1988) exists; its bands were not checked, and no property here is in Sabah.' },
    { what: 'Purchase legal fees on a purchase at auction', why: 'Sarawak’s Rules do not settle the purchaser’s advocate’s share at auction: rule 13(b) names it only for several lots bought under one title, rules 1 and 2 presume a sale and purchase agreement, and rule 3 charges three-quarters for a transfer alone; the instrument a chargee’s sale under the Land Code passes title by was not read. The line stays at rule 1’s full scale on the bid; your lawyer’s quote takes its place (1.3.0).' },
    { what: 'Purchase legal fees on a purchase from a developer', why: 'whether rule 1’s full scale or rule 2’s and rule 3’s three-quarters applies turns on what your lawyer is engaged for — the SPA and the transfer, or the SPA now and the transfer when the title issues — not on the route. The line stays at rule 1’s full scale; your lawyer’s quote takes its place (1.3.0). Rule 12’s half scale for a housing estate of 25 units or more, under RM100,000, is held and not applied.' },
    { what: 'Lines whose rule differs by property class, for a commercial property or land', why: 'the security a commercial lender takes, a commercial purchase’s searches, commercial and land deposits, and the valuation of a bare parcel were not checked: those lines are not charged for the class (1.2.0) and the cash required is partial, naming them — see “Commercial property and land” above.' },
    { what: 'Gains tax on a later sale (RPGT)', why: 'outside this rulebook. Schedule 5’s rates and Schedule 4’s exemption (RM10,000 or 10% of the gain, whichever is greater, for an individual) now read in the Attorney General’s Chambers’ updated text of Act 169 as at 1 January 2025, and they match this tool’s schedule; that text is not the authentic reprint, and amendments after 1 January 2025 were not read, so the schedule stays marked unverified. Budget 2027 proposes no change.' },
  ],
};

/* A banded scale applied to a base: each band's slice at its rate. `unit`
   rounds the base UP to the scale's own unit first — the Stamp Act's "for
   every RM100 or fractional part", "RM5 for every RM1,000 or fractional
   part" — which, every band boundary being a multiple of the unit, is the
   same as rounding the last band's slice. */
function feeScaleAmount(scale, base, { unit = null, minimumFee = null } = {}) {
  let left = isNum(unit) && unit > 0 ? Math.ceil(base / unit - 1e-9) * unit : base, total = 0;
  for (const [size, rate] of scale) {
    const slice = Math.min(left, size);
    total += slice * rate; left -= slice;
    if (left <= 0) break;
  }
  /* Whole sen: a band's rate times a whole-ringgit slice is exact in sen,
     and floating point is not. */
  total = Math.round(total * 100) / 100;
  return isNum(minimumFee) ? Math.max(total, minimumFee) : total;
}
/* The weaker of two provenances, for a line charged on other lines: a tax
   at a verified rate on an unknown fee is an unknown amount. */
const FEE_PROVENANCE_ORDER = ['unknown', 'estimated', 'quote', 'verified'];
const feeWeaker = (a, b) => (FEE_PROVENANCE_ORDER.indexOf(a) <= FEE_PROVENANCE_ORDER.indexOf(b) ? a : b);

/* Resolves one line to an amount, or to an explicit reason it has none.
   Returns { id, amount, provenance, status, label, line, why } — the amount
   is null unless the line can actually be computed, and callers must not
   coerce that null to zero. `provenance` is the line's own, or the weakest
   of it and the lines it is charged on (`basedOn`); `status` is what the
   ledger's older readers ask: 'verified', 'placeholder' (an estimate, or
   an amount resting on one), 'quote', or 'unset' (no amount). */
function resolveFee(lineId, bases = {}, { basedOn = null } = {}) {
  const line = FEE_TABLE.lines[lineId];
  if (!line) return { id: lineId, amount: null, provenance: 'unknown', status: 'unset', label: lineId, why: 'No such fee line.' };
  let provenance = line.provenance;
  for (const p of [].concat(basedOn || [])) if (p) provenance = feeWeaker(provenance, p);
  const out = { id: lineId, amount: null, provenance, status: 'unset', label: line.label, line,
                why: line.unset ? 'No value has been entered for this line.' : null };
  if (line.unset) return out;

  const base = line.appliesTo ? bases[line.appliesTo] : null;
  /* A line that documents its base (the loan's legal fees) has nothing to
     charge without one: no loan is no fee, not the scale's minimum. */
  if (line.needsBase && isNum(base) && !(base > 0)) { out.amount = 0; out.status = provenance === 'verified' ? 'verified' : provenance === 'quote' ? 'quote' : 'placeholder'; out.why = 'Nothing to charge it on.'; return out; }
  if (line.basis === 'percent') {
    if (!isNum(base) || !isNum(line.percent)) { out.why = 'Rate or base is missing.'; return out; }
    out.amount = base * line.percent / 100;
  } else if (line.basis === 'percentOfFees') {
    if (!isNum(base) || !isNum(line.percent)) { out.why = 'Rate or fee base is missing.'; return out; }
    out.amount = Math.round(base * line.percent) / 100;
  } else if (line.basis === 'fractionOfFee') {
    /* A share of another line's amount, capped: the charge's stamp, one-fifth
       of the loan agreement's duty and at most RM10 (Item 27(b)). */
    if (!isNum(base) || !isNum(line.fraction)) { out.why = 'The fee it is a share of is missing.'; return out; }
    out.amount = Math.round(Math.min(base * line.fraction, isNum(line.maximum) ? line.maximum : Infinity) * 100) / 100;
  } else if (line.basis === 'perInstrument') {
    /* So much an instrument registered: the transfer, and the charge where
       there is a loan. */
    if (!isNum(base) || !isNum(line.perInstrument)) { out.why = 'The instruments to register are not known.'; return out; }
    out.amount = base * line.perInstrument;
  } else if (line.basis === 'fixed' || line.basis === 'quote') {
    if (!isNum(line.fixed)) { out.why = 'No amount has been entered.'; return out; }
    out.amount = line.fixed;
  } else if (line.basis === 'scale') {
    if (!Array.isArray(line.scale) || !isNum(base)) { out.why = 'The scale has not been filled in.'; return out; }
    out.amount = feeScaleAmount(line.scale, base, { unit: line.unit, minimumFee: line.minimumFee });
    /* The share of the scale the rule charges in the case the line assumes
       (Sarawak's rule 7: the full scale plus one-quarter), rounded to the
       sen. IN WHOLE SEN (the 20 Oct 2026 sweep, auction-4): the scale is
       already to the sen, so it is taken as a whole number of sen, and a
       whole number × 1.25 is exact in binary — a true half sen rounds up.
       In ringgit, 3,367.02 × 1.25 × 100 came to 420,877.49999999994, and
       RM4,208.775 rounded down to RM4,208.77 at about 6% of bids, up at
       the rest. */
    if (isNum(line.multiplier)) out.amount = Math.round(Math.round(out.amount * 100) * line.multiplier) / 100;
  }
  if (isNum(out.amount)) out.status = provenance === 'verified' ? 'verified' : provenance === 'quote' ? 'quote' : 'placeholder';
  return out;
}

/* THE CLASS GATE (FEE_TABLE.classRules, 1.2.0). The words a gated line
   reads, and whether a line is gated for a class: its own rule, or —
   for a line charged on others — any line it follows. Residential is the
   class every line was checked for: never gated. */
const FEE_CLASS_WORD = { commercial: 'commercial property', land: 'land' };
const feeGateWords = (cls) => `Unavailable — not yet checked for ${FEE_CLASS_WORD[cls] || cls}`;
function feeClassGated(lineId, cls) {
  if (!FEE_CLASS_WORD[cls]) return false;
  const r = FEE_TABLE.classRules.lines[lineId];
  if (!r) return false;
  return r.follows ? r.follows.some(id => feeClassGated(id, cls)) : r[cls] === 'gated';
}
/* A resolved line, gated for the class where its rule is: no amount, the
   class named, the reason kept. A quotation the reader entered stands,
   and so does a line with nothing to charge (no loan, no loan fees). A
   line charged on others is gated when one it is charged on, as resolved
   here (`on`), is gated. */
function feeGate(r, cls, { on = null } = {}) {
  if (!r || !FEE_CLASS_WORD[cls] || r.quotedLine || r.provenance === 'quote' || r.why === 'Nothing to charge it on.') return r;
  const rule = FEE_TABLE.classRules.lines[r.id];
  const gated = rule?.follows ? (on || []).some(b => b?.gated) : feeClassGated(r.id, cls);
  if (!gated) return r;
  return { ...r, amount: null, status: 'unset', gated: cls, why: feeGateWords(cls), gateWhy: rule?.whyBy?.[cls] || rule?.why || null };
}
/* "a, b and c". */
const feeList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const feeLower = (s) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
/* THE CASH REQUIRED, PARTIAL (1.2.0): the gated lines a total leaves out,
   or null. `words`: "partial: excludes loan legal fees and … — not yet
   checked for commercial property". */
function cashPartial(m) {
  /* In the rulebook's class-table order: the legal fees and their tax
     first, then the valuation, then the estimates. */
  const order = Object.keys(FEE_TABLE.classRules.lines);
  const g = (m?.missingCostLines || []).filter(x => x.gated).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  if (!g.length) return null;
  const cls = g[0].gated, labels = g.map(x => feeLower(x.label));
  return { cls, lines: g, labels, n: g.length,
    words: `partial: excludes ${feeList(labels)} — not yet checked for ${FEE_CLASS_WORD[cls]}`,
    short: `partial — ${g.length} line${g.length === 1 ? '' : 's'} not checked for ${cls === 'land' ? 'land' : 'commercial'}` };
}
/* "CASH REQUIRED (WITH A 3-MONTH RESERVE)" (the owner's decision of 11 Oct
   2026; the claims audit, rank 9: F-06, R-11). It was "Safe cash
   required", and "safe" promised a safety the figure is not: it is the cash
   to complete, the renovation and set-up, and the reserve the reader
   chose to hold — the total the Scenario Lab, the homepage and
   /property-investing call "Cash required". The months are the deal's own
   (3 unless the reader changes them); a table of several deals whose
   reserves differ says "the reserve". Where a figure is short of a line it
   says "— partial" or "so far" after this, as before. */
function cashRequiredLabel(...models) {
  const months = [...new Set(models.map(m => m?.reserveMonths).filter(isNum))];
  return months.length === 1 ? `Cash required (with a ${months[0]}-month reserve)` : 'Cash required (with the reserve)';
}

/* What the rulebook still needs, so it can be reported rather than discovered. */
const feeLinesWith = (...provenances) => Object.entries(FEE_TABLE.lines)
  .filter(([, l]) => provenances.includes(l.provenance)).map(([id, l]) => ({ id, label: l.label, note: l.note }));
/* Anything that is not a checked figure. The distinction the reader needs
   first is checked or not; the line says which of the two it is. */
const unconfirmedFeeLines = () => feeLinesWith('estimated', 'unknown');

/* ---- how a fee line says what it is, wherever it is shown ---- */
const feeDay = (iso) => {
  const t = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(t.getTime()) ? t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(iso || '');
};
/* The D6 badge of a resolved line: by its provenance (KIND_OF_FEE), and
   Unavailable where it has no amount. */
/* The D6 kind of a resolved line: a quote on a line that names its own
   (mortgage protection: a lender's or insurer's quotation, Quoted) wears
   that; any other by its provenance (KIND_OF_FEE). */
const feeKindBadge = (r, amount = r?.amount) => (!isNum(amount) ? 'unavailable'
  : r?.provenance === 'quote' && r.line?.quoteKind ? r.line.quoteKind : KIND_OF_FEE[r?.provenance] || 'unavailable');
/* Which of the ledger's five kinds a resolved line is (FEE_TABLE.categories):
   a quotation entered is a quotation, whatever line it stands in
   (quotedLine: the reader's figure itself — not a tax charged on it, which
   stays the statutory charge it is). */
const feeKindOf = (r) => (r?.quotedLine ? 'quotation' : r?.line?.category || null);
function feeBadge(r, amount = r?.amount) {
  const kind = feeKindBadge(r, amount);
  const line = r.line || {};
  /* A line not charged on this deal (no loan, no valuation) says why, not
     that its rate is verified (the 17 Oct review of the check-pack fixes). */
  const fine = r.notCharged ? r.why
    : `${FEE_PROVENANCE[r.provenance]?.word || r.provenance} — ${line.jurisdiction || 'no jurisdiction'}${line.source?.title ? `; ${line.source.title}` : ''}`;
  return kindBadge(kind, { fine });
}
/* "Verified · Sarawak — assumes one advocate acts for you and the bank…",
   "Estimated · Federal — a verified rate on an estimated fee". A quote is
   the reader's own, whatever line it stands in. */
function feeProvenanceLine(r) {
  const line = r.line || {};
  /* Gated for the class (1.2.0): what it is, and why. */
  if (r.gated) return `${r.why}${r.gateWhy ? `: ${feeLower(r.gateWhy)}` : ''}`;
  /* Not charged on this deal (no loan, no lender's valuation): why. */
  if (r.notCharged) return r.why;
  const word = FEE_PROVENANCE[r.provenance]?.word || r.provenance;
  if (r.provenance === 'quote') return line.quoteKind === 'quoted' ? `${word} — the lender’s or insurer’s quotation you entered, not the rulebook’s` : `${word} — yours, not the rulebook’s`;
  const parts = [word, line.jurisdiction || null].filter(Boolean).join(' · ');
  const via = r.provenance !== line.provenance && FEE_PROVENANCE[line.provenance]
    ? ` — a ${FEE_PROVENANCE[line.provenance].word.toLowerCase()} rate on an ${FEE_PROVENANCE[r.provenance]?.word.toLowerCase()} fee` : '';
  const assumes = line.assumes && r.provenance === 'verified' ? ` — assumes ${line.assumes}` : '';
  return `${parts}${via}${assumes}`;
}
/* The uncertain lines, named with their amounts: "valuation fee RM1,194
   (estimated), …". `money`: the format of the place it is said. */
function feeUncertainWords(m, money = (v) => fmtAmount(v, 'MYR')) {
  return (m.unconfirmedLines || []).map(x => `${x.label.charAt(0).toLowerCase()}${x.label.slice(1)} ${money(x.amount)} (${FEE_PROVENANCE[x.provenance]?.word.toLowerCase() || x.provenance})`).join(', ');
}
/* The cash required by the ledger's kinds (dealModel's ledgerSplit), in the
   rulebook's order, then the buyer's own money and figures, then the
   optional lines left out: "By kind: statutory charges RM14,383.68; …". */
function ledgerSplitWords(m, money = (v) => fmtAmount(v, 'MYR')) {
  const s = m?.ledgerSplit;
  if (!s) return '';
  /* A kind whose lines are all unpriced (gated for the class, or not
     priced) is not "none" (the 20 Oct 2026 sweep, land-commercial-1). */
  const unpriced = new Set((m.costGroups || []).flatMap(g => g.items).filter(it => !isNum(it[1]) && it[2]?.provenance).map(it => feeKindOf(it[2])).filter(Boolean));
  /* What of a kind rests on a line not checked — estimated, or under a rule
     not known — said beside it (the 20 Oct 2026 sweep, copy-property-14),
     so the kinds and the "rests on unverified or unknown lines" total the
     paragraph gives after them agree: the valuation fee and its tax are
     professional fees on a published scale AND estimated. The estimates'
     own kind is all of it. */
  const unchecked = (k) => (s.kinds[k]?.lines || []).filter(l => l.provenance && l.provenance !== 'verified' && l.provenance !== 'quote');
  const est = (k) => { const xs = unchecked(k); if (!xs.length || k === 'estimate') return '';
    return ` (${money(xs.reduce((t, l) => t + l.amount, 0))} of it ${xs.every(l => l.provenance === 'estimated') ? 'estimated' : 'unverified or unknown'})`; };
  const parts = Object.keys(FEE_TABLE.categories).map(k => `${FEE_TABLE.categories[k].toLowerCase()} ${s.kinds[k]?.lines.length ? money(s.kinds[k].total) + (unpriced.has(k) ? ' so far' : '') + est(k) : unpriced.has(k) ? 'not priced' : 'none'}`);
  parts.push(`your own money and figures (the deposit, the renovation, the reserve and what you entered) ${money(s.kinds.own.total)}`);
  const out = (s.optionalOut || []).map(x => `${x.label.replace(/^Optional: /, '')} is not included`);
  return `By kind: ${parts.join('; ')}.${out.length ? ` Optional, left out: ${out.join('; ')}.` : ''}`;
}
/* WHAT THE UNCERTAIN LINES ARE, IN ONE WORD (the Day-10 pre-audit, CL-10):
   "estimated" where every one of them is an estimate — the sample's four
   are — and "unverified or unknown" only where a line really rests on a
   rule not known. The Lab's card said "unverified", the calculator
   "unverified or unknown" and /property-investing "estimated", of one set.
   `short`: the Lab card's one word. */
const feeUncertainKind = (m, short = false) => {
  const xs = m?.unconfirmedLines || [];
  return xs.length && xs.every(x => x.provenance === 'estimated') ? 'estimated' : short ? 'unverified' : 'unverified or unknown';
};
const feeUncertainHeadline = (m) => `${fmtAmount(m.unconfirmedCost, 'MYR')} of this rests on ${feeUncertainKind(m)} lines`;

/* A rule's jurisdiction, dates and source, as list entries. */
const feeBookFacts = (x) => {
  const src = x.source || {};
  return [
    el('dt', {}, 'Jurisdiction'), el('dd', {}, x.jurisdiction),
    el('dt', {}, x.effectiveAsAt ? 'In force as at' : 'Effective from'),
    el('dd', {}, x.effectiveFrom ? `${feeDay(x.effectiveFrom)}${x.effectiveAsAt ? ' — the date of the text read; the rate is older' : ''}` : 'No date: no rule fixes it'),
    el('dt', {}, 'Source'), el('dd', {}, [src.url ? el('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.title) : src.title,
      src.citation ? el('span', { class: 'fee-book-cite' }, ` (${src.citation})`) : null]),
    el('dt', {}, 'Checked'), el('dd', {}, feeDay(x.checkedOn)),
  ];
};
/* THE RULEBOOK, PUBLISHED (/data-sources#fee-rulebook): its version and
   the day it was checked, then each line — its provenance badge and word,
   jurisdiction, effective date and source — the rules held for reference,
   what is held but not applied, and what could not be verified and why.
   One entry a line rather than a wide table: a phone reads it as cards
   without a sideways scroll. */
function feeRulebookCard() {
  const card = el('section', { class: 'card fee-book', id: 'fee-rulebook', style: 'margin-bottom:var(--md)', 'aria-labelledby': 'fee-rulebook-h' });
  card.append(el('div', { class: 'card-hd' }, el('div', {}, [
    el('h2', { class: 'h-card', id: 'fee-rulebook-h' }, 'Property fee rulebook'),
    el('p', { class: 'caption', style: 'margin-top:2px' },
      `Version ${FEE_TABLE.version}, checked ${feeDay(FEE_TABLE.checkedOn)}. The duties and fees the property calculator charges on a purchase, each with the rule it comes from. Research, not advice: confirm every line with the lender, the solicitor and the authority before relying on it.`),
  ])));
  card.append(el('dl', { class: 'fee-book-dl fee-book-key', 'aria-label': 'What each provenance means' },
    Object.values(FEE_PROVENANCE).flatMap(v => [el('dt', {}, v.word), el('dd', {}, v.note)])));
  /* By the ledger's five kinds, in their order, each with what it means —
     the split the calculator's ledger and the Lab's evidence show. A kind
     no line of the rulebook has (quotations are the reader's own) is said,
     not dropped. */
  for (const [cat, catLabel] of Object.entries(FEE_TABLE.categories)) {
    const lines = Object.entries(FEE_TABLE.lines).filter(([, l]) => l.category === cat);
    card.append(el('h3', { class: 'fee-book-h3', 'data-fee-kind': cat }, catLabel));
    card.append(el('p', { class: 'metaline' }, FEE_TABLE.categoryNotes?.[cat] || ''));
    if (!lines.length) continue;
    const list = el('ul', { class: 'fee-book-list' });
    for (const [id, line] of lines) {
      const kind = KIND_OF_FEE[line.provenance] || 'unavailable';
      list.append(el('li', { class: 'fee-book-line', 'data-fee-line': id, 'data-fee-provenance': line.provenance, 'data-fee-kind': cat }, [
        el('p', { class: 'fee-book-name' }, [el('strong', {}, line.optional ? line.optionalLabel || line.label : line.label), ' ', kindBadge(kind, { fine: FEE_PROVENANCE[line.provenance]?.word }),
          el('span', { class: 'fee-book-cat' }, line.optional ? 'Off by default' : catLabel)]),
        el('dl', { class: 'fee-book-dl' }, [
          el('dt', {}, 'Provenance'), el('dd', {}, FEE_PROVENANCE[line.provenance]?.word || line.provenance),
          ...feeBookFacts(line),
          ...(line.assumes ? [el('dt', {}, 'Assumes'), el('dd', {}, line.assumes)] : []),
        ]),
        line.effectiveNote ? el('p', { class: 'metaline' }, line.effectiveNote) : null,
        line.note ? el('p', { class: 'metaline' }, line.note) : null,
      ]));
    }
    card.append(list);
  }
  card.append(el('p', { class: 'metaline fee-book-total-rule' },
    'No total is called verified while any line in it is not: wherever the cash required is shown, the amount resting on estimated or unknown lines is stated beside it.'));
  /* BY PROPERTY CLASS (1.2.0): which lines are charged on a commercial
     property and on land, which are not yet checked for them, and why. */
  const cr = FEE_TABLE.classRules;
  card.append(el('h3', { class: 'fee-book-h3', id: 'fee-rulebook-class' }, 'Commercial property and land'));
  card.append(el('p', { class: 'metaline' }, `Every line was checked for a residential purchase. On a commercial property or on land, a line whose rule differs by class and has not been checked for it is not charged: it reads “Unavailable — not yet checked”, and the cash required is a partial total that names it. A line whose rule is the same for every class is charged as for any property. A quotation you enter stands for any class. Checked ${feeDay(cr.checkedOn)}.`));
  const word = (id, cls) => (cr.lines[id].follows ? 'As the lines it is charged on' : cr.lines[id][cls] === 'gated' ? 'Not yet checked — Unavailable' : 'Charged: the same rule');
  card.append(el('ul', { class: 'fee-book-list fee-book-class' }, Object.keys(cr.lines).map(id => el('li', { class: 'fee-book-line', 'data-fee-class-line': id,
    'data-commercial': cr.lines[id].follows ? 'follows' : cr.lines[id].commercial, 'data-land': cr.lines[id].follows ? 'follows' : cr.lines[id].land }, [
    el('p', { class: 'fee-book-name' }, el('strong', {}, FEE_TABLE.lines[id].label)),
    el('dl', { class: 'fee-book-dl' }, [el('dt', {}, 'Commercial'), el('dd', {}, word(id, 'commercial')), el('dt', {}, 'Land'), el('dd', {}, word(id, 'land'))]),
    el('p', { class: 'metaline' }, cr.lines[id].why)]))));
  /* BY PURCHASE ROUTE (1.3.0): which of Sarawak's rules prices the
     purchase legal fees on each route, as read in the gazette — decided,
     or not, and why. */
  const rr = FEE_TABLE.routeRules;
  card.append(el('h3', { class: 'fee-book-h3', id: 'fee-rulebook-route' }, 'Purchase legal fees by purchase route'));
  card.append(el('p', { class: 'metaline' }, [`Sarawak’s rules decide the purchaser’s advocate’s share by the instruments the advocate handles, not by the route. A route’s own share is applied only where the text decides it; where it does not, the line stays at rule 1’s full scale and your lawyer’s quote, once entered, takes its place. Read in the gazette, checked ${feeDay(rr.checkedOn)}: `,
    el('a', { href: rr.source.url, target: '_blank', rel: 'noopener noreferrer' }, rr.source.title), el('span', { class: 'fee-book-cite' }, ` (${rr.source.citation})`), '.']));
  const routeWord = { assumed: 'Charged: the line’s assumption', 'not-decided': 'Not decided by the Rules — the line stands; your quote replaces it' };
  card.append(el('ul', { class: 'fee-book-list fee-book-route' }, Object.entries(rr.routes).map(([id, r]) => el('li', { class: 'fee-book-line', 'data-fee-route': id, 'data-status': r.status }, [
    el('p', { class: 'fee-book-name' }, [el('strong', {}, r.label), el('span', { class: 'fee-book-cat' }, routeWord[r.status] || r.status)]),
    el('p', { class: 'metaline' }, r.charged),
    el('p', { class: 'metaline' }, r.why)]))));
  if ((rr.held || []).length) card.append(el('ul', { class: 'fee-book-notes' }, rr.held.map(x => el('li', { 'data-fee-held': x.rule }, [el('strong', {}, x.rule), ` — ${x.what}`]))));
  /* Verified, and applied to nothing here: another jurisdiction's rule. */
  const refs = Object.entries(FEE_TABLE.reference || {});
  if (refs.length) {
    card.append(el('h3', { class: 'fee-book-h3' }, 'Held for reference: another jurisdiction’s rule'));
    card.append(el('ul', { class: 'fee-book-list' }, refs.map(([id, ref]) => el('li', { class: 'fee-book-line', 'data-fee-ref': id }, [
      el('p', { class: 'fee-book-name' }, [el('strong', {}, ref.label), el('span', { class: 'fee-book-cat' }, 'Not applied')]),
      el('dl', { class: 'fee-book-dl' }, [el('dt', {}, 'Provenance'), el('dd', {}, FEE_PROVENANCE[ref.provenance]?.word || ref.provenance), ...feeBookFacts(ref)]),
      ref.note ? el('p', { class: 'metaline' }, ref.note) : null,
    ]))));
  }
  if ((FEE_TABLE.notApplied || []).length) {
    card.append(el('h3', { class: 'fee-book-h3' }, 'Held, and not applied by default'));
    card.append(el('ul', { class: 'fee-book-notes' }, FEE_TABLE.notApplied.map(x => el('li', {}, [el('strong', {}, x.title), ` — ${x.what} Source: `,
      x.source?.url ? el('a', { href: x.source.url, target: '_blank', rel: 'noopener noreferrer' }, x.source.title) : (x.source?.title || 'none'),
      /* One text node, as the served page parses it: a "." beside the
         proposal's words would be two in the live page and one served. */
      x.proposed ? `. ${x.proposed.what} Source: ` : '.',
      ...(x.proposed ? [(x.proposed.source?.url ? el('a', { href: x.proposed.source.url, target: '_blank', rel: 'noopener noreferrer' }, x.proposed.source.title) : (x.proposed.source?.title || 'none')), '.'] : [])]))));
  }
  if ((FEE_TABLE.unverified || []).length) {
    card.append(el('h3', { class: 'fee-book-h3' }, 'What could not be verified, and why'));
    card.append(el('ul', { class: 'fee-book-notes' }, FEE_TABLE.unverified.map(x => el('li', {}, [el('strong', {}, x.what), ` — ${x.why}`]))));
  }
  if ((FEE_TABLE.changelog || []).length) {
    card.append(el('h3', { class: 'fee-book-h3' }, 'What changed'));
    card.append(el('ul', { class: 'fee-book-notes fee-book-changes' }, FEE_TABLE.changelog.map(x => el('li', { 'data-fee-version': x.version }, [el('strong', {}, `${x.version}, ${feeDay(x.date)}`), ` — ${x.what}`]))));
  }
  return card;
}

/* Kept as thin wrappers so existing callers keep working while the registry
   becomes the single source of the numbers. */
function stampDutyMOT(price) {
  const r = resolveFee('transferStampDuty', { price });
  return isNum(r.amount) ? r.amount : 0;
}
const loanStampDuty = (loan) => {
  const r = resolveFee('loanStampDuty', { loan });
  return isNum(r.amount) ? r.amount : 0;
};
/* Deliberately NOT a working percentage. The prototype's flat 1.1% could not
   reproduce any banded remuneration rules, and a number nobody can check
   against the cited source is the defect, not the size of the number. It is
   the Sarawak scale now (the rulebook), and null where it cannot be priced. */
const legalFeesBuy = (price) => {
  const r = resolveFee('purchaseLegal', { price });
  return isNum(r.amount) ? r.amount : null;
};

/* RPGT for an individual Malaysian citizen, by completed years of holding. */
/* ==========================================================================
   THE GAINS TAX ON SELLING, MOVED UNDER THE SAME GOVERNANCE AS EVERY FEE
   --------------------------------------------------------------------------
   This was four hardcoded numbers with no source, no effective date and no
   review owner, sitting beside a fee table where every line carries all three.
   It was also the largest single charge in the exit, and it silently assumed
   one kind of seller — an assumption the product stated in prose on one screen
   and nowhere else.

   It now assumes nothing. Who is selling is an input, because the rate genuinely
   differs, and it differs most in the years people actually sell.

   STILL UNVERIFIED, and marked so. Moving a number into a registry does not
   check it. What changes is that the number can now be checked, dated and
   owned, and that it says out loud that nobody has done so yet. */
const RPGT_SCHEDULE = {
  status: 'unverified',
  source: 'Real Property Gains Tax Act 1976, Schedule 5',
  sourceUrl: null,
  effectiveFrom: null, verifiedAt: null, verifiedBy: null,
  reviewOwner: null, nextReviewDue: null,
  note: 'Rates are set by Schedule 5 and amended at Budget. Confirm the current schedule, '
      + 'the disposer category that applies, and any exemption order in force before relying on this.',

  /* WHEN THE HOLDING PERIOD STARTS (the 12 Oct 2026 audit, #3), read in the
     Act itself. A purchase under an SPA is acquired on the SPA's date —
     for a new development, years before vacant possession — so a timed new
     development's holding period runs from the SPA month (ndTimingOf,
     75-property-grade.js), not from the keys. The rates above stay marked
     unverified; this rule is not a rate. */
  acquisitionDate: {
    rule: 'A disposal under a written agreement takes place on the date of the agreement, and the acquirer’s acquisition on the same date — so a purchase under an SPA is acquired on the SPA’s date.',
    citation: 'Real Property Gains Tax Act 1976 (Act 169), Schedule 2, paragraph 15(1)(a) and 15(2)',
    source: 'Laws of Malaysia, Act 169, the Attorney General’s Chambers’ updated text as at 1 January 2025 (an updated text, not the authentic reprint)',
    sourceUrl: 'https://lom.agc.gov.my/ilims/upload/portal/akta/outputaktap/1982253_BI/Act%20169%20(Online%202025).pdf',
    checkedOn: '2026-10-13',
    note: 'Paragraph 16: a contract whose disposal needs the approval of the Government or a State Government dates from that approval instead. A conditional contract otherwise dates from when it was made.',
  },

  /* Rate by completed years between acquisition and disposal. The final entry
     applies to every later year.

     `who` is the category as the middle of a sentence names it. The sentences
     lower-cased `short` instead, and printed "the nil rate for citizen or pr"
     and "no individual exemption applies to malaysian company". */
  categories: {
    citizen: {
      label: 'An individual who is a Malaysian citizen or permanent resident',
      short: 'Citizen or PR',
      who: 'a citizen or permanent resident',
      individual: true,
      rates: [[1, 30], [2, 30], [3, 30], [4, 20], [5, 15], [Infinity, 0]],
    },
    company: {
      label: 'A company incorporated in Malaysia',
      short: 'Malaysian company',
      who: 'a Malaysian company',
      individual: false,
      rates: [[1, 30], [2, 30], [3, 30], [4, 20], [5, 15], [Infinity, 10]],
      note: 'A company does not reach a nil rate however long it holds. This is one of the '
          + 'costs of the corporate structure that is easy to miss at the point of incorporating.',
    },
    foreign: {
      label: 'An individual who is not a citizen or permanent resident, or a foreign company',
      short: 'Non-citizen',
      who: 'a non-citizen',
      individual: false,
      rates: [[1, 30], [2, 30], [3, 30], [4, 30], [5, 30], [Infinity, 10]],
    },
  },

  /* Schedule 4 relief, available to an individual only. Applied because leaving
     it out overstates the charge on exactly the disposals where the charge
     bites — the early years. */
  individualRelief: {
    label: 'Schedule 4 exemption',
    basis: 'greaterOf',
    fixed: 10000,
    percentOfGain: 10,
    status: 'unverified',
    source: 'Real Property Gains Tax Act 1976, Schedule 4',
    sourceUrl: null,
    effectiveFrom: null, verifiedAt: null, verifiedBy: null,
    note: 'Available to an individual, not to a company. Once per disposal.',
  },
};

const RPGT_CATEGORY_IDS = Object.keys(RPGT_SCHEDULE.categories);
const rpgtCategory = (id) => RPGT_SCHEDULE.categories[id] || RPGT_SCHEDULE.categories.citizen;

/* The rate alone, for the places that only need to label a band. */
function rpgtRate(years, categoryId = 'citizen') {
  const c = rpgtCategory(categoryId);
  const y = Math.max(1, Math.ceil(num0(years)));
  for (const [upTo, rate] of c.rates) if (y <= upTo) return rate;
  return c.rates[c.rates.length - 1][1];
}

/* The whole charge, computed the way the Act computes it: a chargeable gain
   after allowable costs, then relief, then the rate. Not a percentage of
   appreciation, which is what a shortcut here would silently become. */
function rpgtCharge({ disposalPrice, acquisitionPrice, acquisitionCosts = 0,
                      disposalCosts = 0, enhancementCosts = 0,
                      holdYears, categoryId = 'citizen' }) {
  const c = rpgtCategory(categoryId);
  const rate = rpgtRate(holdYears, categoryId);

  const allowable = num0(acquisitionCosts) + num0(disposalCosts) + num0(enhancementCosts);
  const rawGain = num0(disposalPrice) - num0(acquisitionPrice) - allowable;
  const chargeableGain = Math.max(0, rawGain);

  /* A loss is not a negative charge. It carries its own treatment, which this
     tool does not model, so it is reported as nil and said to be nil. */
  if (chargeableGain <= 0) {
    return { rate, chargeableGain: 0, relief: 0, taxable: 0, tax: 0, rawGain,
             allowable, category: c, categoryId,
             why: rawGain < 0
               ? 'Sold for less than it cost after allowable expenses, so there is no gain to charge. Relief for a loss is not modelled here.'
               : 'No chargeable gain.' };
  }

  const r = RPGT_SCHEDULE.individualRelief;
  const relief = c.individual
    ? Math.min(chargeableGain, Math.max(num0(r.fixed), chargeableGain * num0(r.percentOfGain) / 100))
    : 0;
  const taxable = Math.max(0, chargeableGain - relief);
  const tax = taxable * rate / 100;

  return {
    rate, chargeableGain, relief, taxable, tax, rawGain, allowable, category: c, categoryId,
    /* A holding period of whole years reads as it always has; a part year
       (a timed new development: 2.5 years to VP and 10 held, 12.5) as it
       is, not rounded up to a year it has not reached. */
    why: rate === 0
      ? `Held ${Number.isInteger(num0(holdYears)) ? Math.ceil(num0(holdYears)) : +num0(holdYears).toFixed(2)} years, which reaches the nil rate for ${c.who}.`
      : c.individual
        ? `${fmtPct(rate, 0)} on the gain after allowable costs, less the exemption of ${fmtAmount(relief, 'MYR')}.`
        : `${fmtPct(rate, 0)} on the gain after allowable costs. No individual exemption applies to ${c.who}.`,
  };
}

function monthlyInstalment(principal, annualRatePct, years) {
  const r = annualRatePct / 100 / 12, n = years * 12;
  if (r === 0) return principal / n;
  return principal * r / (1 - Math.pow(1 + r, -n));
}
function balanceAfter(principal, annualRatePct, years, monthsElapsed) {
  const r = annualRatePct / 100 / 12, n = years * 12;
  const pmt = monthlyInstalment(principal, annualRatePct, years);
  if (r === 0) return Math.max(0, principal - pmt * monthsElapsed);
  return Math.max(0, principal * Math.pow(1 + r, monthsElapsed) - pmt * (Math.pow(1 + r, monthsElapsed) - 1) / r);
}

/* ==========================================================================
   CITY AREA MAP

   A relative-position diagram, not a map. There is no basemap, no road, no
   coastline and no boundary — drawing one would need tiles, which means an
   external service on every page view, a licence for commercial use and a
   network dependency in a file that otherwise has none. What this shows is
   where the areas of one city sit in relation to each other, which is the
   question a buyer comparing Permyjaya with Senadin actually has.

   Every point carries the confidence its coordinate was graded with when it
   was cached. A locality is the mapped place; a named feature is the road or
   parcel carrying the area's own name; a landmark proxy is a building that
   happens to sit inside the area, and is drawn hollow because it is somewhere
   in the right neighbourhood and no more precise than that.
   ========================================================================== */
let sarawakGeo = null, sarawakIncome = null, geoLoadState = 'idle';
/* The everyday-reach evidence (data/sarawak-reach.json; 77-property-reach.js), asked for on its own so a page that
   needs only it — the Scenario Lab, the data-sources page — does not fetch the positions and the income cache too. */
let sarawakReach = null, reachLoadState = 'idle';

/* 'failed' when the positions did not arrive. The file ships with the site,
   so an absence is a failed load, not a build without it — and a request
   that failed outright (offline, a dropped connection) threw here, left the
   state at 'loading' for good, and the area screen went on saying the
   positions were loading, or that none had been retrieved for Kuching. It
   is not retried on every redraw; a reload asks again. */
async function loadSarawakLayers() {
  if (geoLoadState !== 'idle') return;
  geoLoadState = 'loading';
  loadReach();
  sarawakGeo = await fetchJson(dataUrl('sarawak-geo.json')).catch(() => null);
  /* Git-ignored while its licence is unconfirmed, so absent is the normal
     case rather than an error — and asked for only on the owner's machine
     (OWNER_MACHINE, 25-universe.js): the deployed site never has it, and
     asking there was a 404 on every property page's first load. */
  sarawakIncome = OWNER_MACHINE ? await fetchJson(dataUrl('sarawak-income.json')).catch(() => null) : null;
  geoLoadState = sarawakGeo ? 'done' : 'failed';
  /* Both views that draw localities, or the second one paints an empty map
     forever: the fetch resolves, the flag flips, and nothing asks again. */
  if (State.view === 'property' || State.view === 'areas' || State.view === 'areaMap') render();
}

/* The owner, 1 Nov 2026: the file that says who lives in a district and what is
   mapped within 5 km of an area. Not retried on every redraw; a reload asks
   again. A failed load leaves every reach line out — nothing is shown in its
   place, and nothing else on the page depends on it. */
async function loadReach() {
  if (reachLoadState !== 'idle') return;
  reachLoadState = 'loading';
  sarawakReach = await fetchJson(dataUrl('sarawak-reach.json')).catch(() => null);
  reachLoadState = sarawakReach ? 'done' : 'failed';
  if (['property', 'areas', 'areaMap', 'propertyLab', 'learn'].includes(State.view)) render();
}

/* THE CONTROL IN USE SURVIVES A REDRAW THE READER DID NOT ASK FOR.
   These pages are drawn at once and drawn again when their data lands: boot
   routes again once the filings are in (95-boot.js), and loadSarawakLayers
   above redraws the two views that draw localities. render() hands focus,
   its caret and what was typed back to the control in use (35-ui.js), for
   these pages as for every other; a point on a locality map, drawn a frame
   after the page, is claimed for cityMap below. */
/* WHETHER A PAGE HERE HAS FINISHED DRAWING ITSELF: the filings have landed or
   failed (boot routes again either way, which redraws) and no locality
   positions are in flight (loadSarawakLayers redraws when they land). After
   this, no redraw is still to come that the reader did not ask for. The
   browser harnesses wait for it instead of sleeping a fixed time after a
   load, which on a loaded machine ended before the page had booted
   ("registerLog is not defined") or before it had redrawn (a check pressed a
   layer, the redraw landed, and focus read <body>). Declared, so it answers
   even from a script that stopped part-way — and then it throws or stays
   false, and the wait says so, rather than reading a half-booted page as
   ready. */
function propertyPagesSettled() {
  /* And no NAPIC division file in flight: the area screen's panel redraws
     the page when one lands (loadNapic, 81-napic.js). */
  return (!realEnabled() || realStatus !== null) && !realPending && geoLoadState !== 'loading' && reachLoadState !== 'loading' && !napicLoading();
}

/* ==========================================================================
   AREA ATTRIBUTES — WHAT IS TRUE OF A LOCALITY, AND WHO SAYS SO
   ==========================================================================
   A screening map wants to answer "which areas flood, and which let quickly".
   This tool holds no answer to either, and the honest response to that is not
   to shade a map with a plausible guess — a coloured polygon is the most
   persuasive thing a product can draw, and one drawn from nothing would be a
   lie a reader could act on with their deposit.

   So every attribute here is RECORDED, with a source, a date and a recorder,
   or it is absent. An area with nothing recorded is drawn as an outline, never
   as a colour on the scale, because "low risk" and "nobody has checked" must
   never look alike.

   Flood classes are ordered, so they take a sequential ramp rather than the
   status palette, which is reserved for system state. The classes come from
   how a purchaser can actually establish the fact — a DID/JPS record, a
   council record, an insurer's terms, or the neighbours' account of the last
   three events — not from a hazard model this product has no right to imply. */
/* ORDINAL CLASSES SHARE ONE COLOUR CONVENTION: DARKER IS MORE TO WORRY ABOUT.
   The tone is written on each class rather than derived from its position in
   the list, so a list can read in its natural order — none known, proposed,
   under construction, completed — while the shading still runs the way a
   reader's eye expects. Deriving tone from index would have forced drainage to
   be listed backwards to avoid shading "completed" as though it were a
   problem. */
const AREA_FLOOD = [
  { id:'none',       label:'No known history',  rank:0, tone:'--seq-2',
    note:'Checked, and no flood record or local account of flooding was found.' },
  { id:'occasional', label:'Occasional',        rank:1, tone:'--seq-4',
    note:'Flooding has happened, but not on a recurring or recent basis.' },
  { id:'recurrent',  label:'Recurrent',         rank:2, tone:'--seq-6',
    note:'Floods repeatedly, on a timescale a landlord would plan around.' },
  { id:'severe',     label:'Severe or deep',    rank:3, tone:'--seq-7',
    note:'Depth or duration sufficient to affect insurance, tenancy or resale.' },
];

const AREA_DRAINAGE = [
  { id:'none',     label:'None known',        rank:3, tone:'--seq-7',
    note:'No drainage or flood-mitigation scheme is known for this locality.' },
  { id:'proposed', label:'Proposed',          rank:2, tone:'--seq-6',
    note:'Announced or gazetted, but not started. A proposal is not a defence.' },
  { id:'building', label:'Under construction',rank:1, tone:'--seq-4',
    note:'Works have started. Disruption now, protection only when complete.' },
  { id:'done',     label:'Completed',         rank:0, tone:'--seq-2',
    note:'Works completed and in service. Record which scheme and when.' },
];

const AREA_INSURANCE = [
  { id:'ready',      label:'Readily available',   rank:0, tone:'--seq-2',
    note:'Flood cover quoted on ordinary terms.' },
  { id:'loaded',     label:'Available, loaded',   rank:1, tone:'--seq-4',
    note:'Quoted with a premium loading, a higher excess, or both.' },
  { id:'restricted', label:'Restricted',          rank:2, tone:'--seq-6',
    note:'Cover offered only with material exclusions or limits.' },
  { id:'declined',   label:'Declined',            rank:3, tone:'--seq-7',
    note:'An insurer declined flood cover for this locality. Lenders often ask.' },
];

/* TITLE CLASS IS NOMINAL, NOT ORDERED.
   Mixed Zone is not "more" than Native Area — they are different classes with
   different transfer restrictions, and a sequential ramp would invent a
   severity ordering the Sarawak Land Code does not have. So a categorical
   theme, validated for this exact five-slot subset: all six checks pass in
   both modes, worst adjacent CVD separation dE 11.3 protan in light and 9.8 in
   dark, every slot clearing 3:1 against its surface.

   `restricted` is carried as data and shown as text in the legend and the
   table. Restriction is a legal fact and may not rest on a hue. */
/* GROUND CONDITIONS — THE COST NOBODY PUTS IN THE SPREADSHEET.
   ---------------------------------------------------------------------------
   Roughly an eighth of Sarawak is peat, almost all of it in the coastal belt
   that runs from Kuching through Sarikei and Mukah to Bintulu — which is also
   where most of the state's people and most of its buildable land are. On deep
   peat a building is piled to a competent stratum and stands still; everything
   NOT piled — the driveway, the apron, the drains, the boundary wall, the
   service connections — sits on ground that keeps consolidating for decades
   after the drains go in.

   That is not a hazard in the flood sense. It is a cost, and it lands years
   after completion, on the exact line items a rental model treats as trivial.
   A calculator that models a 4.3% interest rate to two decimal places and says
   nothing about whether the plot needs 18-metre piles is precise about the
   wrong thing.

   The classes are what a soil investigation report says, in the words it says
   them. Nothing here is inferred from the map: a locality's ground is recorded
   from a borehole log, a neighbour's piling record, or the engineer who did the
   scheme next door, and until somebody records it the answer is that nobody
   here knows. */
const AREA_GROUND = [
  { id:'rock',        label:'Rock or dense residual', rank:0, tone:'--seq-2',
    note:'Competent stratum near the surface. Conventional footings; no settlement expected.' },
  { id:'residual',    label:'Residual soil',          rank:1, tone:'--seq-3',
    note:'Weathered in place, typically on higher ground. Conventional foundations usually adequate; slope stability becomes the question instead.' },
  { id:'alluvial',    label:'Soft alluvial clay',     rank:2, tone:'--seq-4',
    note:'River or coastal deposit. Piling generally required for anything above a single storey, and long-term settlement of unpiled ground is normal.' },
  { id:'peat-shallow',label:'Peat, under 3 m',        rank:3, tone:'--seq-5',
    note:'Piled through to a competent stratum. The building stands; aprons, drives, drains and boundary walls settle around it and need re-levelling.' },
  { id:'peat-deep',   label:'Peat, 3 m or deeper',    rank:4, tone:'--seq-7',
    note:'Deep piling, and it is the dominant cost of building. Surrounding ground consolidates for decades after drainage; service connections and drainage falls are recurring maintenance, not one-off defects.' },
  { id:'fill',        label:'Filled or reclaimed',    rank:4, tone:'--seq-6',
    note:'Made ground of unrecorded origin and compaction. Until the fill is characterised, nothing about foundation cost can be assumed — this is the class that most often turns out worse than expected.' },
];

/* COASTAL AND SUBSIDENCE EXPOSURE — WHAT IS OBSERVED, NOT WHAT IS FORECAST.
   ---------------------------------------------------------------------------
   Deliberately separate from ground conditions, because the two answer
   different questions and a reader needs both. Ground conditions say what the
   soil IS. This says what is currently happening to the site because of where
   it sits: tide, shoreline, salt, or ground going down.

   Sarawak's subsidence is overwhelmingly peat consolidation following drainage,
   not tectonic movement — which matters, because it means the cause is usually
   a drainage scheme somebody built, the rate is highest in the first years
   after it, and it is a thing a neighbour can describe. So it is recorded as an
   observation with a date, and the date is load-bearing: "settling" in 2009 and
   "settling" in 2026 are different statements about the same plot.

   No forecast is offered and none should be inferred. This product holds no
   subsidence model, no sea-level projection and no shoreline survey. */
const AREA_COASTAL = [
  { id:'none',      label:'None known',           rank:0, tone:'--seq-2',
    note:'Checked, and no tidal influence, shoreline retreat, salinity or settlement was found or reported.' },
  { id:'tidal',     label:'Tidal influence',      rank:1, tone:'--seq-4',
    note:'Tide backs up the drainage on spring tides, whether or not the site has ever flooded. Sets a floor under how well the site can ever drain.' },
  { id:'saline',    label:'Saline intrusion',     rank:2, tone:'--seq-5',
    note:'Salt in groundwater or supply. Attacks reinforcement and shortens the life of concrete and buried services; a durability cost rather than an event.' },
  { id:'settling',  label:'Ground settling',      rank:3, tone:'--seq-6',
    note:'Ground movement observed — stepped cracking, doors out of square, aprons parting from the building, services pulled apart. Record when it was observed; the rate matters more than the fact.' },
  { id:'erosion',   label:'Shoreline or bank erosion', rank:4, tone:'--seq-7',
    note:'Active loss of land at the coast or riverbank. The only class here where the parcel itself can shrink, and the one to verify against a survey rather than an account.' },
];

const AREA_TITLE = TITLE_TYPES.filter(t => t.id !== 'unknown').map((t, i) => ({
  id: t.id, label: t.label, note: t.note, restricted: !!t.restricted,
  tone: `--s${i + 1}`,
}));

const FLOOD_BY_ID = Object.fromEntries(AREA_FLOOD.map(f => [f.id, f]));

/* Where an area fact can legitimately come from. Anything else is hearsay and
   is recorded as such rather than refused — a half-remembered account is worth
   writing down before it is lost, provided it is never shown as a finding. */
const AREA_SOURCES = [
  { id:'did',       label:'DID / JPS flood record', verified:true },
  { id:'council',   label:'Local council record',   verified:true },
  { id:'insurer',   label:'Insurer terms or quote', verified:true },
  { id:'valuer',    label:'Valuer or agent report', verified:true },
  { id:'site',      label:'Own site visit',         verified:true },
  /* ADDED WITH GROUND CONDITIONS AND TITLE, BECAUSE NEITHER HAD A SOURCE TO
     NAME. The list was written for flood and insurance and covered those well;
     a borehole log had to be filed as "own site visit" and a title search as a
     "local council record", which is not where either comes from. A provenance
     ladder that cannot name the actual authority quietly turns every reading
     into an approximation of itself. */
  { id:'landsurvey', label:'Land and Survey Department', verified:true },
  { id:'soil',      label:'Soil investigation or borehole log', verified:true },
  { id:'engineer',  label:'Engineer or piling contractor record', verified:true },
  { id:'surveyor',  label:'Licensed land surveyor',   verified:true },
  { id:'neighbour', label:'Neighbour or occupier account', verified:false },
  { id:'unstated',  label:'Not stated',             verified:false },
];
const AREA_SOURCE_BY_ID = Object.fromEntries(AREA_SOURCES.map(s => [s.id, s]));

/* THE FIVE RECORDABLE FACTS ABOUT A LOCALITY.
   Each is stored the same way — a class or a number, a source, a date, a
   reference — so the recorder, the map, the table and the filters are written
   once rather than five times, and a sixth attribute is a row here rather than
   a new subsystem. `caveat` prints wherever the attribute is shown; the title
   one is not optional wording. */
const AREA_ATTRS = [
  { id:'flood', label:'Flood exposure', short:'Flood', kind:'class', classes:AREA_FLOOD,
    why:'Recorded from a DID/JPS record, a council record, an insurer or a site account. Nothing is inferred.' },
  { id:'title', label:'Predominant title class', short:'Title', kind:'class', classes:AREA_TITLE,
    why:'The class most of this locality is held under. Individual titles vary and only the title document is authoritative.',
    caveat:'Title classification recorded from user input. Eligibility has not been verified. Confirm with a Sarawak property lawyer and the Land and Survey Department.' },
  { id:'drainage', label:'Drainage or mitigation works', short:'Drainage', kind:'class', classes:AREA_DRAINAGE,
    why:'Whether a drainage or flood-mitigation scheme exists for this locality, and how far along it is.' },
  { id:'insurance', label:'Flood cover appetite', short:'Insurance', kind:'class', classes:AREA_INSURANCE,
    why:'What an insurer actually quoted for this locality. Record the insurer and the date — appetite moves after a flood year.' },
  { id:'ground', label:'Ground conditions', short:'Ground', kind:'class', classes:AREA_GROUND,
    why:'Recorded from a soil investigation report, a piling record, or the engineer on a neighbouring scheme. Never inferred from the map.',
    caveat:'Ground conditions are recorded from user input and have not been verified. A soil investigation is the only authority on what a site will cost to build on.' },
  { id:'coastal', label:'Coastal and subsidence exposure', short:'Coastal', kind:'class', classes:AREA_COASTAL,
    why:'What is observed at the site now — tide, salt, settlement or erosion. This product holds no subsidence model and no shoreline survey, and offers no forecast.' },
  { id:'lease', label:'Typical remaining lease', short:'Lease', kind:'number', unit:'years', invert:true,
    why:'Years remaining on the predominant title in this locality. Shorter terms shade darker, because a short residue affects both financing and resale.' },
];
const ATTR_BY_ID = Object.fromEntries(AREA_ATTRS.map(a => [a.id, a]));
const attrClass = (attr, id) => (attr.classes || []).find(c => c.id === id) || null;

State.areaProfiles = store.read('areaProfiles', {});
const saveAreaProfiles = () => store.write('areaProfiles', State.areaProfiles);
const areaKey = (city, area) => `${city}|${area}`;
const areaProfile = (city, area) => State.areaProfiles[areaKey(city, area)] || null;
const areaAttr = (city, area, attrId) => areaProfile(city, area)?.[attrId] || null;

/* One writer for all five. `rec` null removes the attribute, and an area whose
   last attribute is removed leaves no empty husk behind in storage. */
function setAreaAttr(city, area, attrId, rec) {
  const k = areaKey(city, area);
  const prev = { ...(State.areaProfiles[k] || {}) };
  const was = prev[attrId] || null;
  if (rec) prev[attrId] = { ...rec, recordedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') };
  else delete prev[attrId];
  /* Logged BEFORE the projection is written. If the write throws — a full
     localStorage quota is the realistic case — the history still says what was
     attempted, which is the more useful of the two records to keep. */
  recordAreaAttr(k, attrId, was, rec ? prev[attrId] : null);
  if (Object.keys(prev).length) State.areaProfiles[k] = prev;
  else delete State.areaProfiles[k];
  saveAreaProfiles();
}

/* WHAT THE REGISTER ALREADY KNOWS ABOUT AN AREA.
   Derived, never stored: the observations are the record, and a cached summary
   beside them is a second answer waiting to disagree with the first.

   `lettingWeeks` is the closest honest proxy for demand this tool holds — how
   long places actually stood empty. It is reported as what it is and never as
   a "demand score", because a score would imply a model that does not exist. */
function areaMetrics(city, area) {
  const rows = (State.observations || []).filter(o => o.city === city && o.area === area);
  const med = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const nums = (id, f) => rows.filter(o => o.kind === id && isNum(f(o))).map(f);
  const achieved = nums('let-rent', o => o.value);
  const asking   = nums('ask-rent', o => o.value);
  const sold     = nums('sold-price', o => o.value);
  const weeks    = nums('vacancy', o => o.value);

  /* RATES ARE HELD IN SQUARE FEET AND CONVERTED AT DISPLAY.
     One stored rate per measure, converted by the reader's chosen unit, so
     RM/m² and RM/sq ft can never disagree by a rounding step — they are the
     same number seen twice. */
  const perSqft = (kind, areaField) => rows
    .filter(o => o.kind === kind && isNum(o.value) && isNum(o[areaField]) && o[areaField] > 0)
    .map(o => o.value / o[areaField]);

  const psf      = perSqft('sold-price', 'sqft');          /* built-up, transacted */
  const landPsf  = perSqft('land-sold', 'landSqft');       /* land, transacted */
  /* A service charge is monthly, so its rate is monthly too. Stated in the
     column heading rather than folded into the number. */
  const mgmtPsf  = perSqft('mgmt-fee', 'sqft');

  /* THE LAST TRANSACTED PRICE — the one figure an owner asks for first.
     Chosen by the date the transaction happened, not the date it was keyed in:
     a record entered today about a 2019 sale is not the latest transaction, and
     sorting by recordedAt would say it was. Asking prices are excluded on
     purpose; a quote is not a transaction. */
  const lastOf = (kind) => rows
    .filter(o => o.kind === kind && isNum(o.value) && o.date)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
  const lastSold = lastOf('sold-price');
  const lastLand = lastOf('land-sold');
  /* The most recent of the two, by the date it happened. `lastSold ||
     lastLand` preferred any built sale to every land sale, so a 2019 house
     beside last month's parcel aged the area at seven years. */
  const lastTransaction = [lastSold, lastLand].filter(Boolean)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;

  /* Which ownership classes the records themselves carry, as opposed to the one
     class recorded for the locality as a whole. A district recorded as mixed
     zone whose transactions are all native area land is telling you something
     the locality-level attribute cannot. */
  const titleMix = rows.reduce((m, o) => {
    if (o.titleType) m[o.titleType] = (m[o.titleType] || 0) + 1;
    return m;
  }, {});

  return {
    total: rows.length,
    achievedRent: med(achieved), achievedN: achieved.length,
    askingRent: med(asking), askingN: asking.length,
    soldN: sold.length, psf: med(psf), psfN: psf.length,
    landPsf: med(landPsf), landPsfN: landPsf.length,
    mgmtPsf: med(mgmtPsf), mgmtPsfN: mgmtPsf.length,
    lastSold, lastLand, lastTransaction,
    titleMix,
    lettingWeeks: med(weeks), lettingN: weeks.length,
    verifiedN: rows.filter(o => observationStanding(o).id === 'verified').length,
    /* How many of the rows behind these medians are worked-example figures.
       The area screen shades a map from them, so it has to be able to say. */
    sampleN: rows.filter(o => o.sample).length,
  };
}

/* THE LAYERS THE MAP AND THE FILTERS SHARE.
   One definition, so a colour on the map and a column in the table can never
   disagree about what an area is. `value` returns null for "nothing recorded",
   which the map draws as an outline and the table prints as a dash — the two
   renderings of the same absence. */
/* WHICH UNIT RATES ARE READ IN.
   Two preferences, not one: floor area is discussed in square feet or square
   metres and land in points or acres, and a single control forcing both to the
   same unit would produce "0.06 points of floor area", which is true and
   useless. Persisted, because a reader who thinks in points thinks in points
   every time they open the page. */
State.rateUnits = {
  built: store.read('rateUnitBuilt', 'sqft'),
  land: store.read('rateUnitLand', 'point'),
};
const setRateUnit = (which, id) => {
  State.rateUnits[which] = id;
  store.write(which === 'built' ? 'rateUnitBuilt' : 'rateUnitLand', id);
};
const builtUnit = () => State.rateUnits.built;
const landUnit = () => State.rateUnits.land;

/* A rate stored per square foot, shown per whatever unit is selected. The
   stored figure never changes; only the divisor does. */
const rateInUnit = (perSqft, unit) => (isNum(perSqft) ? perSqft * areaUnit(unit).per : null);

/* THE EVERYDAY-REACH LAYERS (the owner, 1 Nov 2026). Sourced, not recorded by
   the reader: each value comes from data/sarawak-reach.json (DOSM population,
   and what OpenStreetMap maps within 5 km, straight line, of the area's point;
   77-property-reach.js). They display a value and shade by it; they never
   sort, rank or add up to a score, and an area with no record stays hollow.
   `badge` is the map card's kind badge: Derived, since a count or a growth is
   arithmetic on what the source publishes. */
const REACH_BADGE = { kind: 'derived', fine: 'Counts of OpenStreetMap features within 5 km, or arithmetic on DOSM population' };
const REACH_MAPPED_WHY = ' Counted within 5 km, straight line, of the area’s single point — not travel time — and “mapped” means at least this many are in OpenStreetMap: it is incomplete, and a count is not a total.';
const REACH_LAYERS = [
  { id:'reachHospitals', label:'Hospitals within 5 km (mapped)', kind:'quantity', unit:'mapped', badge: REACH_BADGE,
    why:'Hospitals mapped in OpenStreetMap near each area.' + REACH_MAPPED_WHY,
    caveat:'OpenStreetMap, as of the date on the area’s “Everyday reach” panel. Where none is mapped, a hospital may exist and not yet be mapped.',
    value:(c, a) => reachCount(c, a, 'hospitals'),
    text:(c, a) => reachCountText(c, a, 'hospitals') },
  { id:'reachSchools', label:'Schools within 5 km (mapped)', kind:'quantity', unit:'mapped', badge: REACH_BADGE,
    why:'Schools mapped in OpenStreetMap near each area; kindergartens, colleges and universities are counted apart.' + REACH_MAPPED_WHY,
    caveat:'Schools are the most under-mapped of these: Sarawak has well over a thousand, and OpenStreetMap holds far fewer.',
    value:(c, a) => reachCount(c, a, 'schools'),
    text:(c, a) => reachCountText(c, a, 'schools') },
  { id:'reachGrowth', label:'District population change since 2020', kind:'quantity', unit:'%', badge: REACH_BADGE,
    why:'How much the population of the district an area lies in has changed between 1 January 2020 and the latest 1 January, as the Department of Statistics Malaysia (DOSM) publishes it.',
    caveat:'District-wide: every area in a district shares one value, and it says nothing of any one area. Districts DOSM redrew in 2025 show no figure, and so are drawn hollow.',
    value:(c, a) => reachGrowth(c, a),
    text:(c, a) => { const v = reachGrowth(c, a); return isNum(v) ? withSign(v, 1, '%') : null; } },
  { id:'reachWork', label:'Places of work mapped within 5 km', kind:'quantity', unit:'mapped', badge: REACH_BADGE,
    why:'Offices, industrial, commercial and retail land-use areas and malls mapped in OpenStreetMap near each area, added as objects.' + REACH_MAPPED_WHY,
    caveat:'These are places of work that are mapped, not jobs: an office and a whole industrial estate count once each, and nothing here knows how many people work in either.',
    value:(c, a) => reachWorkCount(c, a),
    text:(c, a) => { const v = reachWorkCount(c, a); return isNum(v) ? (v ? `${fmtNum(v, 0)} mapped` : 'none mapped') : null; } },
];

const AREA_LAYERS = [
  /* The recorded attributes, in registry order, so adding one adds a layer. */
  ...AREA_ATTRS.map(attr => attr.kind === 'class' ? {
    id: attr.id, label: attr.label, kind:'class', attr, unit:'',
    why: attr.why, caveat: attr.caveat,
    value:(c, a) => areaAttr(c, a, attr.id)?.class || null,
    text:(c, a) => attrClass(attr, areaAttr(c, a, attr.id)?.class)?.label || null,
  } : {
    id: attr.id, label: attr.label, kind:'quantity', attr, unit: attr.unit,
    invert: attr.invert, why: attr.why, caveat: attr.caveat,
    value:(c, a) => { const v = areaAttr(c, a, attr.id)?.value; return isNum(v) ? v : null; },
    text:(c, a) => { const v = areaAttr(c, a, attr.id)?.value; return isNum(v) ? `${fmtNum(v, 0)} ${attr.unit}` : null; },
  }),
  { id:'achievedRent', label:'Achieved rent, median', kind:'quantity',
    unit:'RM/month', why:'Median of the achieved rents you have recorded for this area. Asking rents are excluded.',
    value:(c, a) => areaMetrics(c, a).achievedRent,
    text:(c, a) => { const v = areaMetrics(c, a).achievedRent; return isNum(v) ? fmtMoney(v, 'MYR', 0) : null; } },
  { id:'lettingWeeks', label:'Weeks vacant, median', kind:'quantity', invert:true,
    unit:'weeks', why:'Median weeks vacant from your own records. This is how long places actually stood empty — it is not a demand score, and no model produces one here.',
    value:(c, a) => areaMetrics(c, a).lettingWeeks,
    text:(c, a) => { const v = areaMetrics(c, a).lettingWeeks; return isNum(v) ? `${fmtNum(v, 1)} wks` : null; } },

  /* BUILT-UP PRICE, in whichever floor-area unit is selected. */
  { id:'psf', label:'Transacted price per unit of floor', kind:'quantity', rateUnit:'built',
    unit:'', why:'Median of transacted prices divided by recorded floor area. Asking prices are excluded, and a record with no floor area cannot contribute.',
    value:(c, a) => rateInUnit(areaMetrics(c, a).psf, builtUnit()),
    text:(c, a) => { const v = rateInUnit(areaMetrics(c, a).psf, builtUnit());
      return isNum(v) ? `${fmtMoney(v, 'MYR', rateDp(builtUnit()))}/${areaUnit(builtUnit()).short}` : null; } },

  /* LAND PRICE, in whichever land unit is selected — points by default, which
     is the unit the transaction was almost certainly negotiated in. */
  { id:'landPsf', label:'Transacted land price per unit', kind:'quantity', rateUnit:'land',
    unit:'', why:'Median of transacted LAND prices divided by recorded land area. A separate measure from the floor-area rate above, not a conversion of it — a shophouse has both and they are different numbers.',
    value:(c, a) => rateInUnit(areaMetrics(c, a).landPsf, landUnit()),
    text:(c, a) => { const v = rateInUnit(areaMetrics(c, a).landPsf, landUnit());
      return isNum(v) ? `${fmtMoney(v, 'MYR', rateDp(landUnit()))}/${areaUnit(landUnit()).short}` : null; } },

  /* MANAGEMENT CHARGE, per unit of floor per month. */
  { id:'mgmtPsf', label:'Management charge per unit of floor', kind:'quantity', invert:true, rateUnit:'built',
    unit:'', why:'Median monthly service charge divided by recorded floor area. Higher shades darker: this is a cost, and the one that most often makes a yield calculation wrong after completion.',
    value:(c, a) => rateInUnit(areaMetrics(c, a).mgmtPsf, builtUnit()),
    text:(c, a) => { const v = rateInUnit(areaMetrics(c, a).mgmtPsf, builtUnit());
      return isNum(v) ? `${fmtMoney(v, 'MYR', 2)}/${areaUnit(builtUnit()).short}/mo` : null; } },

  /* WHEN, not how much — the map shades by how stale the newest transaction is.
     An area whose last recorded sale was in 2019 is not comparable to one that
     transacted last month, and a price column alone hides that entirely.
     Named for what it measures, the newest transaction the reader recorded:
     its label was the phrase the extraction specification bans (section 13,
     wording-check.mjs), which the served area screen now carries as text
     (prerender, 2026-10-03), where no disclaimer stands beside it. */
  { id:'lastSoldAge', label:'Age of the newest recorded transaction', kind:'quantity', invert:true,
    unit:'months', why:'Months since the most recent transaction you have recorded, by the date it happened rather than the date it was keyed in. Nothing recorded means unexamined, not current.',
    value:(c, a) => { const m = areaMetrics(c, a); const l = m.lastTransaction;
      return l ? monthsSince(l.date) : null; },
    text:(c, a) => { const m = areaMetrics(c, a); const l = m.lastTransaction;
      if (!l) return null; const n = monthsSince(l.date);
      return isNum(n) ? `${fmtNum(n, 0)} mo` : null; } },

  { id:'evidence', label:'Records held', kind:'quantity',
    unit:'records', why:'How much evidence you hold for this area at all. An area with none is not a low-risk area; it is an unexamined one.',
    value:(c, a) => areaMetrics(c, a).total || null,
    text:(c, a) => { const v = areaMetrics(c, a).total; return v ? `${v}` : null; } },

  /* Last: the sourced layers, after the ones a reader records. */
  ...REACH_LAYERS,
];

/* Whole months between a recorded date and today. Null for an unparseable or
   future date rather than a negative age, which would shade a typo as the
   freshest evidence on the map. */
function monthsSince(iso) {
  if (!iso) return null;
  const then = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(then.getTime())) return null;
  const months = (Date.now() - then.getTime()) / (1000 * 60 * 60 * 24 * 30.4375);
  return months < 0 ? null : months;
}
const LAYER_BY_ID = Object.fromEntries(AREA_LAYERS.map(l => [l.id, l]));

/* Five steps of one hue. A quantity is banded against the range PRESENT IN
   THIS CITY rather than an absolute scale, because RM1,800 means something
   different in Kuching and in Bintulu, and the map is read one city at a time. */
const SEQ_STEPS = ['--seq-2', '--seq-3', '--seq-4', '--seq-6', '--seq-7'];
function layerBands(layer, cityId, areaNames) {
  if (layer.kind === 'class') return { kind:'class' };
  const vals = areaNames.map(n => layer.value(cityId, n)).filter(isNum);
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  return { kind:'quantity', lo, hi };
}
function layerColour(layer, bands, v) {
  if (v == null || !bands) return null;
  /* A class carries its own tone, whether it came from the sequential ramp
     (flood, drainage, insurance) or the categorical theme (title). One lookup
     for both, because the difference between them is which tokens the class
     list was given, not how a colour is found. */
  if (bands.kind === 'class') {
    const c = attrClass(layer.attr, v);
    return c ? `var(${c.tone})` : null;
  }
  if (!isNum(v)) return null;
  const span = bands.hi - bands.lo;
  let t = span > 0 ? (v - bands.lo) / span : 0.5;
  if (layer.invert) t = 1 - t;
  return `var(${SEQ_STEPS[Math.min(SEQ_STEPS.length - 1, Math.floor(t * SEQ_STEPS.length))]})`;
}

const AREA_CONFIDENCE = {
  'locality':       { r:6.5, fill:true,  label:'Mapped locality' },
  'named-feature':  { r:5.5, fill:true,  label:'Road or parcel of the same name' },
  'city-point':     { r:8,   fill:false, label:'City centre point' },
  'landmark-proxy': { r:5,   fill:false, label:'A landmark inside the area' },
};

/* Equirectangular, corrected for latitude. Over one city this is accurate to
   well under the precision the points themselves have. */
/* `paint` is optional. Without it this is the locality map it always was; with
   it, each point takes the layer's colour and an area with nothing recorded
   keeps a hollow, dashed mark. That distinction is the whole point: an
   unexamined area must never be able to look like a safe one. */
let cityMapFocus = null;
/* A point on the map that had focus when the page was redrawn is named here,
   and the map drawn in its place hands focus to it — render() (35-ui.js)
   cannot, because the new map draws a frame after the page. */
redrawFocusClaims.push((a) => {
  const map = a.closest('svg[data-city]');
  if (!map || !a.dataset?.area) return false;
  cityMapFocus = { city: map.dataset.city, name: a.dataset.area };
  return true;
});
/* The map's box: 40px round the points, at most 460px tall and at least
   200px. */
const CITY_MAP_BOX = { pad: 40, maxH: 460, minH: 200 };
/* Where a town's points lie, on one scale for both axes: longitude shortened
   by the cosine of the middle latitude, latitude downwards. */
function cityMapSpan(areas) {
  const lats = areas.map(([, a]) => a.lat), lons = areas.map(([, a]) => a.lon);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const kx = Math.cos(midLat * Math.PI / 180);
  const xs = lons.map(l => l * kx), ys = lats.map(l => -l);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  return { kx, x0, x1, y0, y1, spanX: (x1 - x0) || 0.01, spanY: (y1 - y0) || 0.01 };
}
/* THE MAP'S ROOM, BEFORE ITS POINTS ARRIVE (2026-10-04, the integration's
   re-verification). A page is served as its first draw, and the area
   screen's first draw comes before the locality positions do: its map card
   was a 120px "Loading" card, and when the positions landed it became the
   645px map (492px on a phone) — under a reader who had scrolled to it, the
   table below dropped 525px, keeping their place by the words at the top of
   the window held nothing below them (notePlace, 35-ui.js). The map's
   height follows from its town's shape (cityMap, below: the width fills the
   box until the height reaches its ceiling), so each town with positions
   has its shape here — its span north to south over its span east to west,
   cityMapSpan's — and while they are on their way the card is drawn whole,
   its heading, legend and notes as they will be, round a box the map's size
   at any width (cityMapHold; styles.css, integration-reverify), with no
   script needed to size it. build.mjs --check holds these to
   data/sarawak-geo.json (mapShapeProblems). A town not here is drawn without
   a map once the positions say so, as before. */
const CITY_MAP_SHAPE = { kuching: 0.678, sibu: 1.0084, miri: 2.973, bintulu: 1.0975 };
function cityMapHold(cityId, waiting) {
  const r = CITY_MAP_SHAPE[cityId];
  const { pad, maxH, minH } = CITY_MAP_BOX;
  return el('div', { class: 'map-hold', style: `--map-r:${r};--map-pad:${pad}px;--map-min:${minH}px;--map-max:${maxH}px` },
    el('p', { class: 'caption map-hold-say',
      'data-now': 'The map needs JavaScript; the table below is the same without it.' }, waiting));
}
/* label: what the diagram is said to be where it stands for something else
   — the Kuching scheme map's fallback (92-kuching-map.js), under which no
   table of localities is listed; maxH: the room it has there, a box of the
   map's fixed height under a line of words (its points keep their 44px). */
function cityMap(cityId, selectedArea, onPick, paint, { label = null, maxH = null } = {}) {
  const city = sarawakGeo?.cities?.[cityId];
  const areas = Object.entries(city?.areas || {});
  const host = el('div', { style: 'width:100%' });
  if (!areas.length) return host;

  chartHost(host, (w) => {
    /* The point to hand focus back to once this drawing replaces the last:
       the one that holds it now, when the map is only being redrawn — the
       host is observed, and a drawing that changes its height draws it
       again — or the one picked on the map this page replaced (see pick). */
    const held = document.activeElement;
    const focusBack = held && host.contains(held) && held.dataset?.area ? held.dataset.area
      : cityMapFocus && cityMapFocus.city === cityId ? cityMapFocus.name : null;
    cityMapFocus = null;
    const { pad, minH } = CITY_MAP_BOX;
    const MAXH = maxH ? Math.max(minH, Math.min(CITY_MAP_BOX.maxH, maxH)) : CITY_MAP_BOX.maxH;
    const { kx, x0, x1, y0, y1, spanX, spanY } = cityMapSpan(areas);
    /* One scale for both axes — a map with two is not a map — with the height
       following from the data rather than a chosen ratio, so a city that is
       long north-to-south gets a tall box instead of a wide empty one. */
    const inner = w - pad * 2;
    /* Fit width first, then shrink if the resulting height would exceed the
       ceiling — a clamp applied after the scale was chosen pushed points
       outside the viewBox, which drew a map with areas missing off the top.
       So the height is (w − 80) × spanY / spanX + 80, between 200 and 460:
       what cityMapHold's box is, above. */
    const scale = Math.min(inner / spanX, (MAXH - pad * 2) / spanY);
    const H = Math.round(Math.max(minH, Math.min(MAXH, spanY * scale + pad * 2)));
    const sx = (v) => (v - (x0 + x1) / 2) * scale + Math.min(w, Math.round(spanX * scale + pad * 2)) / 2;
    const sy = (v) => pad + (v - (y0 + y1) / 2) * scale + (H - pad * 2) / 2;

    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    /* The box hugs the points: viewBox spans the content, and the element is
       centred rather than stretched. */
    const contentW = Math.min(w, Math.round(spanX * scale + pad * 2));
    svg.setAttribute('viewBox', `0 0 ${contentW} ${H}`);
    svg.setAttribute('width', String(contentW)); svg.setAttribute('height', String(H));
    svg.setAttribute('style', 'display:block;margin:0 auto;max-width:100%');
    /* A group, as the heatmap is (30-charts.js): its points are buttons. As
       an img, whose contents are one picture to a screen reader, the eight
       buttons inside it were not there at all, and an ARIA checker calls an
       img holding tab stops a nested interactive control. */
    svg.setAttribute('role', 'group');
    /* Which town's map, so a redraw can name a focused point back to it (redrawFocusClaims, above). */
    svg.setAttribute('data-city', cityId);
    /* Built by hand rather than through the chart layer, so it needed the tab
       stop adding separately — and did not have one. */
    svg.setAttribute('tabindex', '0');
    svg.classList.add('chart-focusable');
    svg.setAttribute('aria-label',
      label || `Relative positions of ${areas.length} areas in ${city.name}. The table below lists the same information.`);

    const mk = (n, attrs = {}) => { const e = document.createElementNS(NS, n);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

    svg.append(mk('rect', { x:0, y:0, width:contentW, height:H, rx:10, fill:'var(--surface-sunk)' }));

    /* A scale bar, because a diagram with no basemap gives no sense of size. */
    const kmPerDeg = 111.32;
    /* scale is pixels per degree, so a bar of n km is n/111.32 degrees of it.
       Derived from scale rather than from a span variable, which is what broke
       this: the spans were split into x and y and the bar kept referencing the
       old single name, throwing inside a ResizeObserver callback where the
       error surfaced as an empty box rather than as a stack trace. */
    /* Sized to the box that is drawn, not to the host. The box hugs the
       points, and a tall city leaves it far narrower than the host: on the
       area screen at 1440px Miri's map is 208px wide and its bar was chosen
       for 1,168 — a 20 km bar running off the edge, its label cut away
       entirely, and Kuching, Sibu and Bintulu lost their labels the same way.
       A bar that does not fit with its label steps down to one that does. */
    const NICE_KM = [1, 2, 5, 10, 20, 50, 100];
    const targetKm = (contentW - pad * 2) / scale * kmPerDeg / 3;
    const fitsBox = (km) => pad + (km / kmPerDeg) * scale + 6 + `${km} km`.length * 7.5 <= contentW - 4;
    let niceKm = NICE_KM.find(v => v >= targetKm) || 100;
    while (!fitsBox(niceKm) && niceKm > NICE_KM[0]) niceKm = NICE_KM[NICE_KM.indexOf(niceKm) - 1];
    const barPx = (niceKm / kmPerDeg) * scale;
    const by = H - 14;
    svg.append(mk('line', { x1:pad, y1:by, x2:pad + barPx, y2:by, stroke:'var(--ink-3)', 'stroke-width':2 }));
    const sl = mk('text', { x:pad + barPx + 6, y:by + 4, fill:'var(--ink-3)', 'font-size':12 });
    sl.textContent = `${niceKm} km`; svg.append(sl);

    /* Two adjacent areas put their labels in the same place — "Marina" and
       "City centre" overlapped and read as one word. Each label claims a box;
       a label whose box hits one already claimed flips beneath its point, and
       flips back only if that is clear too. */
    const claimed = [], unlabelled = [];
    /* Every marker is an obstacle from the start, so a label never lands on a
       point belonging to a different area. */
    areas.forEach(([, a]) => {
      const cf0 = AREA_CONFIDENCE[a.confidence] || AREA_CONFIDENCE['landmark-proxy'];
      const px = (a.lon * kx - (x0 + x1) / 2) * scale + Math.min(w, Math.round(spanX * scale + pad * 2)) / 2;
      const py = pad + (-a.lat - (y0 + y1) / 2) * scale + (H - pad * 2) / 2;
      /* Include the selection ring, which extends 5px beyond the marker. */
      const rr = cf0.r + 3 + (a === (city.areas[selectedArea]) ? 5 : 0);
      claimed.push({ x1:px - rr, x2:px + rr, y1:py - rr, y2:py + rr });
    });
    const hits = (b) => claimed.some(c => !(b.x2 < c.x1 || b.x1 > c.x2 || b.y2 < c.y1 || b.y1 > c.y2));

    areas.forEach(([name, a]) => {
      const cf = AREA_CONFIDENCE[a.confidence] || AREA_CONFIDENCE['landmark-proxy'];
      const cx = sx(a.lon * kx), cy = sy(-a.lat);
      const on = name === selectedArea;
      const g = mk('g', { tabindex:'0', role:'button', style:'cursor:pointer', 'data-area': name,
        'aria-label': name + '. ' + cf.label + '. '
          + (paint ? (paint.describe ? paint.describe(name) + '. ' : '') : '')
          + (State.observations || []).filter(o => o.city === cityId && o.area === name).length
          + ' observation(s) recorded. ' + (on ? 'Currently selected.' : 'Select this area.') });

      /* AN INVISIBLE HIT CIRCLE, FIRST IN THE GROUP.
         The visible point is 6.5px and the whole group measured 11x11 — a
         target a fingertip cannot reliably land on, and there are eight of
         them packed into one map. Enlarging the mark would turn a locality map
         into a scatter of blobs and destroy the spatial reading it exists for,
         so the target grows and the mark does not: r=22 gives the 44px
         diameter the standard asks for. Painted first so it sits beneath the
         real circles, and fill 'transparent' rather than 'none' because a hit
         test ignores an unfilled shape. */
      g.append(mk('circle', { cx, cy, r:22, fill:'transparent', stroke:'none' }));

      /* A ring behind the selected point rather than a colour change, so the
         selection survives a colourblind reading. */
      if (on) g.append(mk('circle', { cx, cy, r:cf.r + 5, fill:'none',
        stroke:'var(--brand)', 'stroke-width':2 }));
      const shade = paint ? paint(name) : null;
      if (shade) {
        /* Painted larger than the plain locality dot, because when the map is
           carrying a measurement the measurement is the subject and the point
           is only where it sits. */
        g.append(mk('circle', { cx, cy, r: cf.r + 2.5, fill: shade,
          stroke:'var(--surface)', 'stroke-width':1.5 }));
      } else if (paint) {
        /* Nothing recorded. Hollow and dashed — the same treatment the tool
           uses everywhere for "not tested", and deliberately not a pale step
           of the ramp, which would read as a low value. */
        g.append(mk('circle', { cx, cy, r: cf.r + 1, fill:'none',
          stroke:'var(--ink-3)', 'stroke-width':1.4, 'stroke-dasharray':'3 2' }));
      } else {
        g.append(mk('circle', { cx, cy, r:cf.r,
          fill: cf.fill ? 'var(--brand)' : 'var(--surface)',
          stroke:'var(--brand)', 'stroke-width': cf.fill ? 1 : 1.6,
          'stroke-dasharray': a.confidence === 'landmark-proxy' ? '3 2' : 'none' }));
      }
      /* A count badge where something has been recorded. The map is the
         natural place to see which areas you have evidence for and which are
         still blank. */
      const obsN = (State.observations || []).filter(o => o.city === cityId && o.area === name).length;
      if (obsN) {
        g.append(mk('circle', { cx:cx + cf.r + 4, cy:cy - cf.r - 2, r:7,
          fill:'var(--bronze)', stroke:'var(--surface)', 'stroke-width':1.5 }));
        const bt = mk('text', { x:cx + cf.r + 4, y:cy - cf.r + 1.5, 'text-anchor':'middle',
          'font-size':12, 'font-weight':700, fill:'var(--surface)' });
        bt.textContent = String(obsN); g.append(bt);
      }

      const halfW = name.length * 3.05 + 4, lh = 13, gap = cf.r + 4;
      /* Tried in order of legibility: centred above, centred below, then to
         either side. The first placement that collides with nothing wins; if
         all four are taken the label goes above anyway, because a slightly
         crowded label is better than a missing one. */
      const places = [
        { x:cx, y:cy - gap - 3, anchor:'middle', box:{ x1:cx - halfW, x2:cx + halfW, y1:cy - gap - 3 - lh, y2:cy - gap } },
        { x:cx, y:cy + gap + 11, anchor:'middle', box:{ x1:cx - halfW, x2:cx + halfW, y1:cy + gap, y2:cy + gap + 13 } },
        { x:cx + gap + 4, y:cy + 4, anchor:'start', box:{ x1:cx + gap + 4, x2:cx + gap + 4 + halfW * 2, y1:cy - 6, y2:cy + 7 } },
        { x:cx - gap - 4, y:cy + 4, anchor:'end', box:{ x1:cx - gap - 4 - halfW * 2, x2:cx - gap - 4, y1:cy - 6, y2:cy + 7 } },
        /* Diagonals, for clusters where the four cardinal slots are all taken —
           Bintulu packs six areas around the town with Samalaju far out, and
           four placements left three labels overlapping. */
        { x:cx + gap, y:cy - gap, anchor:'start', box:{ x1:cx + gap, x2:cx + gap + halfW * 2, y1:cy - gap - lh, y2:cy - gap + 2 } },
        { x:cx - gap, y:cy - gap, anchor:'end',   box:{ x1:cx - gap - halfW * 2, x2:cx - gap, y1:cy - gap - lh, y2:cy - gap + 2 } },
        { x:cx + gap, y:cy + gap + 8, anchor:'start', box:{ x1:cx + gap, x2:cx + gap + halfW * 2, y1:cy + gap - 2, y2:cy + gap + 11 } },
        { x:cx - gap, y:cy + gap + 8, anchor:'end',   box:{ x1:cx - gap - halfW * 2, x2:cx - gap, y1:cy + gap - 2, y2:cy + gap + 11 } },
      ];
      const inside = (b) => b.x1 >= 2 && b.x2 <= contentW - 2 && b.y1 >= 2 && b.y2 <= H - 2;
      const place = places.find(pl => !hits(pl.box) && inside(pl.box));

      /* Bintulu spans 0.9km to 62km — Samalaju is 57km from a town centre that
         has six areas within two kilometres of it. At a scale that fits the
         outlier those six are a few pixels apart, and no placement rule can
         separate their labels because the geometry does not separate them.
         Printing overlapping text would be worse than printing none: the
         selected area is always labelled, the rest stay clickable and remain in
         the table, and the caption reports how many were left off. */
      if (place || on) {
        const put = place || places[0];
        claimed.push(put.box);
        const t = mk('text', { x:put.x, y:put.y,
          'text-anchor':put.anchor, 'font-size':12, 'font-weight': on ? 640 : 500,
          fill: on ? 'var(--ink)' : 'var(--ink-2)' });
        t.textContent = name;
        g.append(t);
      } else unlabelled.push(name);

      /* Both callers redraw the page on a pick, and the map with it, so the
         point that had focus was destroyed and focus fell to <body> — a
         keyboard reader choosing an area had to Tab back from the top of the
         page. The point is remembered and takes focus again when the new map
         is drawn, which happens a frame later: the host has no width until it
         is in the page, so chartHost draws it from its resize observer. */
      if (focusBack === name) queueMicrotask(() => { if (g.isConnected) g.focus({ preventScroll: true }); });
      const pick = () => {
        if (document.activeElement === g) cityMapFocus = { city: cityId, name };
        if (onPick) onPick(name);
      };
      g.addEventListener('click', pick);
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      svg.append(g);
    });

    if (unlabelled.length) {
      const note = mk('text', { x:contentW / 2, y:16, 'text-anchor':'middle',
        'font-size':12, fill:'var(--ink-3)' });
      note.textContent = `${unlabelled.length} label${unlabelled.length > 1 ? 's' : ''} hidden — areas too close to separate`;
      svg.append(note);
    }
    return svg;
  });
  return host;
}

/* ==========================================================================
   METRIC DICTIONARY — ONE DEFINITION, THREE LANGUAGES

   English carries the full analytical product. Bahasa Malaysia and Chinese
   carry the property calculator's summary, which is where a Sarawak buyer
   most needs to read in their own language and least needs the surrounding
   equity apparatus.

   The rule that matters: one dictionary, not three. A term translated
   separately in three places drifts, and a metric that means one thing in
   English and a slightly different thing in Bahasa is a worse failure than
   leaving it untranslated — the reader cannot see the discrepancy. Formulas
   are never restated per language; only the label moves.
   ========================================================================== */
const LANGUAGES = [
  { id:'en', label:'English',          native:'English' },
  { id:'ms', label:'Bahasa Malaysia',  native:'Bahasa Malaysia' },
  { id:'zh', label:'Chinese',          native:'简体中文' },
];

const METRIC_DICTIONARY = {
  grossYield:      { en:'Gross yield',              ms:'Hasil sewa kasar',        zh:'租金毛回报率' },
  netCashFlow:     { en:'Net cash flow',            ms:'Aliran tunai bersih',     zh:'净现金流' },
  breakEvenRent:   { en:'Break-even rent',          ms:'Sewa pulang modal',       zh:'收支平衡租金' },
  dataCompleteness:{ en:'Data completeness',        ms:'Kelengkapan data',        zh:'数据完整度' },
  baseCaseModel:   { en:'Base-case model estimate', ms:'Anggaran model kes asas', zh:'基准情景模型估值' },
  netYield:        { en:'Net yield',                ms:'Hasil sewa bersih',       zh:'租金净回报率' },
  totalInitialCash:{ en:'Cash required including reserve', ms:'Tunai diperlukan termasuk rizab', zh:'所需现金（含储备金）' },
  monthlyInstalment:{ en:'Monthly instalment',      ms:'Ansuran bulanan',         zh:'每月供款' },
  vacancy:         { en:'Vacancy',                  ms:'Kekosongan',              zh:'空置率' },
  evidenceQuality: { en:'Evidence quality',         ms:'Kualiti bukti',           zh:'证据质量' },
};

/* The property workflow itself, not only its summary.
   ---------------------------------------------------------------------------
   The summary was translated and the reasoning behind it was not, which meant a
   Bahasa or Chinese reader could see the outputs and not the assumptions
   producing them — the least useful half to translate first, in a product whose
   argument is that the assumptions are the point.

   Sarawak statutory land classes keep the English term alongside the local one,
   because a buyer has to match what they read here against what is printed on a
   title document. Malaysian tax terms use the words that appear on the actual
   bill — cukai pintu for assessment, cukai tanah for quit rent — rather than a
   literal rendering nobody would recognise on a council notice. */
const PROPERTY_I18N = {
  /* evidence quality */
  'ev.verified':  { en:'Verified transaction', ms:'Transaksi disahkan', zh:'已核实交易' },
  'ev.public':    { en:'Public data', ms:'Data awam', zh:'公开数据' },
  'ev.user':      { en:'You supplied', ms:'Daripada anda', zh:'您提供' },
  'ev.developer': { en:'Developer supplied', ms:'Daripada pemaju', zh:'发展商提供' },
  'ev.estimated': { en:'Estimated', ms:'Anggaran', zh:'估算' },
  'ev.assumed':   { en:'Assumed', ms:'Andaian', zh:'假设' },
  'ev.illustrative_default': { en:'Illustrative default', ms:'Nilai lalai ilustratif', zh:'示例默认值' },
  /* the ten risk questions */
  'chk.title-restricted': { en:'Is the title Native Area Land, NCR or another restricted class?', ms:'Adakah hakmilik ini Tanah Kawasan Bumiputera (Native Area Land), NCR atau kelas terhad lain?', zh:'地契是否属土著地区土地（Native Area Land）、土著习俗地（NCR）或其他受限地类？' },
  'chk.lease-remaining':  { en:'Have you confirmed the tenure on the title — freehold, or the years of lease remaining and whether an extension has been applied for?', ms:'Adakah anda telah mengesahkan pegangan pada hakmilik — pegangan bebas, atau baki tahun pajakan dan sama ada lanjutan tempoh telah dipohon?', zh:'你是否已核实地契上的年限——永久地契，或租约尚余多少年、是否已申请延长？' },
  'chk.strata-issued':    { en:'For an apartment: has the strata title issued, or is it still a master title?', ms:'Bagi apartmen: adakah hakmilik strata telah dikeluarkan, atau masih hakmilik induk?', zh:'公寓单位：分层地契是否已发出，还是仍属总地契？' },
  'chk.flood':            { en:'Is the site in an area with a known flood history?', ms:'Adakah tapak ini terletak di kawasan yang ada sejarah banjir?', zh:'该地点是否位于已知有水灾记录的地区？' },
  'chk.single-employer':  { en:'Does rental demand here depend on one employer or one industry?', ms:'Adakah permintaan sewa di sini bergantung pada satu majikan atau satu industri?', zh:'这里的租赁需求是否依赖单一雇主或单一行业？' },
  'chk.transient-demand': { en:'Is demand driven by students, O&G rotation staff or construction workers?', ms:'Adakah permintaan didorong oleh pelajar, pekerja rotasi O&G atau pekerja binaan?', zh:'需求是否由学生、油气（O&G）轮班员工或建筑工人带动？' },
  'chk.parking':          { en:'Is the unit hard to rent without parking?', ms:'Adakah unit ini sukar disewakan tanpa tempat letak kereta?', zh:'没有停车位，这个单位是否难以出租？' },
  'chk.supply':           { en:'Is there substantial unsold or newly completed supply nearby?', ms:'Adakah banyak unit belum terjual atau baru siap berhampiran?', zh:'附近是否有大量未售出或刚竣工的单位？' },
  'chk.comparables':      { en:'Have you verified comparable rental transactions, not asking prices?', ms:'Adakah anda telah mengesahkan transaksi sewa setanding, bukan kadar sewa yang diminta?', zh:'是否已核实同类单位的实际成交租金，而非叫价？' },
  'chk.resale-time':      { en:'Have you established how long a resale would realistically take in this district?', ms:'Adakah anda telah memastikan berapa lama jualan semula secara realistik mengambil masa di daerah ini?', zh:'你是否已确认在这个县转售实际需要多久？' },
  /* calculator inputs — every label in Your deal, which the summary's note
     says is translated. Twenty-five of its fifty were missing and stayed
     English under a note in Bahasa Malaysia saying they were not. */
  'in.city':      { en:'City', ms:'Bandar', zh:'城市' },
  'in.district':  { en:'District or neighbourhood', ms:'Daerah atau kawasan kejiranan', zh:'地区或社区' },
  'in.propertyType':{ en:'Property type', ms:'Jenis hartanah', zh:'产业类型' },
  'in.assetClass':{ en:'Asset class', ms:'Kelas aset', zh:'资产类别' },
  'in.titleType': { en:'Title class', ms:'Kelas hakmilik', zh:'地契类别' },
  'in.remainingLease':{ en:'Years remaining on the lease (0 if freehold)', ms:'Baki tahun pajakan (0 jika pegangan bebas)', zh:'租约剩余年数（永久地契填 0）' },
  'in.project':   { en:'Project', ms:'Projek', zh:'项目' },
  'in.sqft':      { en:'Built-up area (sq ft)', ms:'Keluasan binaan (sq ft)', zh:'建筑面积 (sq ft)' },
  'in.landSqft':  { en:'Land area (sq ft, 0 if none)', ms:'Keluasan tanah (sq ft, 0 jika tiada)', zh:'土地面积 (sq ft，无则填 0)' },
  'in.parking':   { en:'Allocated parking bays', ms:'Petak letak kereta diperuntukkan', zh:'分配的停车位' },
  'in.price':     { en:'Purchase price (RM)', ms:'Harga belian (RM)', zh:'购买价格 (RM)' },
  /* The subsale evidence (the property decision layer, P2). */
  'in.askingPrice':   { en:'Asking price (RM)', ms:'Harga diminta (RM)', zh:'要价 (RM)' },
  'in.tenancy':       { en:'Existing tenancy', ms:'Penyewaan sedia ada', zh:'现有租约' },
  'in.tenancyRent':   { en:'Rent under the existing tenancy (RM a month)', ms:'Sewa di bawah penyewaan sedia ada (RM sebulan)', zh:'现有租约的租金 (每月 RM)' },
  'in.condition':     { en:'Condition', ms:'Keadaan', zh:'状况' },
  'in.buildingAge':   { en:'Age of the building (years)', ms:'Usia bangunan (tahun)', zh:'建筑楼龄 (年)' },
  'in.chargesToBuyer':{ en:'Outstanding charges passed to you (RM)', ms:'Caj tertunggak yang dipindahkan kepada anda (RM)', zh:'转由您承担的欠缴费用 (RM)' },
  'in.evidenceFrom':  { en:'Where this figure came from', ms:'Sumber angka ini', zh:'此数字的来源' },
  'in.bankValuation': { en:'Bank or valuer estimate (RM, 0 if not yet known)', ms:'Nilaian bank atau penilai (RM, 0 jika belum diketahui)', zh:'银行或估价师估值 (RM，未知则填 0)' },
  'in.renovation':{ en:'Renovation and furnishing (RM)', ms:'Ubah suai dan perabot (RM)', zh:'装修与家具 (RM)' },
  'in.bookingDepositPaid':{ en:'Booking deposit already paid (RM)', ms:'Deposit tempahan yang telah dibayar (RM)', zh:'已付订金 (RM)' },
  'in.renoRentUpliftPct':{ en:'Share of the rent that depends on the renovation (%)', ms:'Bahagian sewa yang bergantung pada ubah suai (%)', zh:'取决于装修的租金比例 (%)' },
  /* An assumption the reader sets, worded as one in each language (the
     claims audit of 11 Oct 2026, R-15). */
  'in.renoValueRecoveryPct':{ en:'Share of the renovation you assume a buyer pays for at exit (%)', ms:'Bahagian kos ubah suai yang anda andaikan dibayar oleh pembeli semasa jualan (%)', zh:'您假设出售时买家为装修支付的比例 (%)' },
  /* The cost lines' fields (QT-03) and the schedule import, in the rail. */
  'cl.item':{ en:'Item', ms:'Butiran', zh:'项目' },
  'cl.amount':{ en:'Amount (RM)', ms:'Amaun (RM)', zh:'金额 (RM)' },
  'cl.kind':{ en:'Kind', ms:'Jenis', zh:'类型' },
  'cl.source':{ en:'Source — where it came from, in your words', ms:'Sumber — dari mana ia datang, dalam kata-kata anda', zh:'来源——用您自己的话说明出处' },
  'cl.date':{ en:'Date', ms:'Tarikh', zh:'日期' },
  'cl.includes':{ en:'What it includes', ms:'Apa yang termasuk', zh:'包括的内容' },
  'cl.excludes':{ en:'What it excludes', ms:'Apa yang tidak termasuk', zh:'不包括的内容' },
  'cl.import':{ en:'Import a cost schedule — a .json or .csv file in the published format', ms:'Import jadual kos — fail .json atau .csv dalam format yang diterbitkan', zh:'导入成本明细表——已发布格式的 .json 或 .csv 文件' },
  'in.downPct':   { en:'Deposit (%)', ms:'Deposit (%)', zh:'头期 (%)' },
  /* On the auction route, beside the Proclamation's own deposit (auction-9). */
  'in.downPctAuction':{ en:'Down payment (%)', ms:'Bayaran pendahuluan (%)', zh:'首付 (%)' },
  'in.ratePct':   { en:'Loan interest rate (%)', ms:'Kadar faedah pinjaman (%)', zh:'贷款利率 (%)' },
  'in.tenureYears':{ en:'Loan tenure (years)', ms:'Tempoh pinjaman (tahun)', zh:'贷款期限 (年)' },
  'in.rent':      { en:'Expected monthly rent (RM)', ms:'Jangkaan sewa bulanan (RM)', zh:'预计月租 (RM)' },
  'in.rentGrowthPct':{ en:'Annual rent growth (%)', ms:'Pertumbuhan sewa tahunan (%)', zh:'年租金涨幅 (%)' },
  /* EACH PERCENTAGE SAYS WHAT IT IS A PERCENTAGE OF (the Day-8 report, its
     item 4): the vacancy of the year; the fee and the reserve of the rent
     collected, after vacancy (dealModel's mgmtY and repairY); the exit
     costs of the sale price (its RM500 minimum in the box's note). */
  'in.vacancyPct':{ en:'Vacancy allowance (% of the year)', ms:'Peruntukan kekosongan (% daripada setahun)', zh:'空置预留 (占全年 %)' },
  'in.maintenance':{ en:'Monthly maintenance (RM)', ms:'Penyelenggaraan bulanan (RM)', zh:'每月维修费 (RM)' },
  'in.sinkingFund':{ en:'Monthly sinking fund (RM)', ms:'Sinking fund bulanan (RM)', zh:'每月储备金 (RM)' },
  'in.assessment':{ en:'Annual assessment (RM)', ms:'Cukai pintu tahunan (RM)', zh:'每年门牌税 (RM)' },
  'in.quitRent':  { en:'Annual quit rent (RM)', ms:'Cukai tanah tahunan (RM)', zh:'每年地税 (RM)' },
  'in.insurance': { en:'Annual insurance (RM)', ms:'Insurans tahunan (RM)', zh:'每年保险费 (RM)' },
  'in.mgmtPct':   { en:'Letting and management fee (% of rent collected)', ms:'Fi sewaan dan pengurusan (% sewa yang dikutip)', zh:'出租与管理费 (占实收租金 %)' },
  'in.repairReservePct':{ en:'Repair reserve (% of rent collected)', ms:'Rizab pembaikan (% sewa yang dikutip)', zh:'维修储备 (占实收租金 %)' },
  'in.selfManaged':{ en:'I will manage this property myself', ms:'Saya akan mengurus hartanah ini sendiri', zh:'我将自行管理此产业' },
  'in.leasingFeeMonths':{ en:'Tenant placement fee (months of rent)', ms:'Fi mendapatkan penyewa (bulan sewa)', zh:'招租费（月租金数）' },
  'in.renewalFeeMonths':{ en:'Renewal fee (months of rent)', ms:'Fi pembaharuan sewaan (bulan sewa)', zh:'续约费（月租金数）' },
  'in.mgmtMinMonthly':{ en:'Minimum monthly fee (RM)', ms:'Fi bulanan minimum (RM)', zh:'每月最低管理费 (RM)' },
  'in.tenancyMonths':{ en:'Expected tenancy length (months)', ms:'Jangkaan tempoh penyewaan (bulan)', zh:'预计租约期（月）' },
  'in.daysToFirstTenant':{ en:'Target days to place a tenant', ms:'Sasaran hari untuk mendapatkan penyewa', zh:'找到租客的目标天数' },
  'in.depositMonths':{ en:'Tenancy deposit held (months)', ms:'Deposit sewaan yang dipegang (bulan)', zh:'所持租赁押金（月）' },
  'in.repairApprovalLimit':{ en:'Repair the manager may authorise without asking (RM)', ms:'Had pembaikan yang boleh diluluskan pengurus tanpa merujuk pemilik (RM)', zh:'管理人无需请示即可批准的维修金额 (RM)' },
  'in.inspectionsPerYear':{ en:'Inspections a year, with a written report', ms:'Pemeriksaan setahun, dengan laporan bertulis', zh:'每年检查次数（附书面报告）' },
  'in.arrearsChaseDays':{ en:'Days late before arrears are chased', ms:'Hari lewat sebelum tunggakan dituntut', zh:'欠租多少天后开始追讨' },
  'in.ownerReportCadence':{ en:'Owner statement', ms:'Penyata pemilik', zh:'业主结单' },
  'in.tenantPaysUtilities':{ en:'Tenant pays utilities, not the owner', ms:'Penyewa membayar utiliti, bukan pemilik', zh:'水电费由租客而非业主支付' },
  /* the four figures whose evidence is graded, named as the rail names them */
  'evr.price':    { en:'Purchase price', ms:'Harga belian', zh:'购买价格' },
  'evr.rent':     { en:'Expected rent', ms:'Jangkaan sewa', zh:'预计租金' },
  'evr.maintenance':{ en:'Maintenance', ms:'Penyelenggaraan', zh:'维修费' },
  'evr.sqft':     { en:'Built-up area', ms:'Keluasan binaan', zh:'建筑面积' },
  'in.holdYears': { en:'Holding period (years)', ms:'Tempoh pegangan (tahun)', zh:'持有期 (年)' },
  'in.apprecPct': { en:'Annual capital growth (%)', ms:'Pertumbuhan modal tahunan (%)', zh:'年资本增值 (%)' },
  'in.sellMonths':{ en:'Expected months to sell', ms:'Jangkaan bulan untuk menjual', zh:'预计出售月数' },
  'in.agentPct':  { en:'Agent commission on exit (% of the sale price)', ms:'Komisen ejen semasa jualan (% harga jualan)', zh:'出售时经纪佣金 (占售价 %)' },
  'in.exitLegalPct':{ en:'Legal costs on exit (% of the sale price)', ms:'Kos guaman semasa jualan (% harga jualan)', zh:'出售时律师费 (占售价 %)' },
  'in.equityReturnPct':{ en:'Assumed equity return (% a year)', ms:'Andaian pulangan ekuiti (% setahun)', zh:'假设股票回报 (每年 %)' },
  /* acquisition costs and the limitation statements */
  'c.deposit':      { en:'Deposit', ms:'Deposit', zh:'头期款' },
  'c.transferDuty': { en:'Transfer stamp duty', ms:'Duti setem pindah milik', zh:'转名印花税' },
  'c.purchaseLegal':{ en:'Purchase legal fees', ms:'Yuran guaman pembelian', zh:'购屋律师费' },
  'c.loanDuty':     { en:'Loan stamp duty', ms:'Duti setem pinjaman', zh:'贷款印花税' },
  'c.emergencyReserve':{ en:'Emergency reserve', ms:'Simpanan kecemasan', zh:'应急储备金' },
  'c.totalInitialCash':{ en:'Cash required including reserve', ms:'Tunai diperlukan termasuk rizab', zh:'所需现金（含储备金）' },
  'c.reserveNote':  { en:'The emergency reserve is not spent. It stays in your account.', ms:'Simpanan kecemasan ini tidak dibelanjakan. Ia kekal dalam akaun anda.', zh:'应急储备金不会被动用，它留在你的户头里。' },
  'c.notValuation': { en:'This is not an official property valuation. In Malaysia that must be carried out by a registered valuer.', ms:'Ini bukan penilaian hartanah rasmi. Di Malaysia, penilaian rasmi mesti dijalankan oleh penilai berdaftar.', zh:'这不是正式的产业估价。在马来西亚，正式估价必须由注册估价师进行。' },
  'c.noModelChange':{ en:'This tool changes no figure on the strength of your answers.', ms:'Alat ini tidak mengubah sebarang angka berdasarkan jawapan anda.', zh:'本工具不会因你的回答而改动任何数字。' },
  'c.titleUnverified':{ en:'Title classification is recorded from what you entered. Eligibility has not been verified.', ms:'Klasifikasi hakmilik direkodkan daripada maklumat yang anda masukkan. Kelayakan belum disahkan.', zh:'地契类别是按你输入的资料记录的，资格尚未核实。' },
  'c.confirmLawyer':{ en:'Confirm with a Sarawak property lawyer and the Land and Survey Department.', ms:'Sahkan dengan peguam hartanah Sarawak dan Jabatan Tanah dan Survei.', zh:'请向砂拉越产业律师及土地与测量局（Land and Survey Department）核实。' },
  'c.noComparable': { en:'No transacted price or rental band is held for this location.', ms:'Tiada harga transaksi atau julat sewa direkodkan untuk lokasi ini.', zh:'此地点没有成交价或租金区间的资料。' },
};

const lang = () => State.lang || 'en';
/* Same fallback rule as tr(): English, never the key. */
const ptr = (key, fallback) => PROPERTY_I18N[key]?.[lang()] || PROPERTY_I18N[key]?.en || fallback || key;
/* Falls back to English rather than to a key. A missing translation should
   read as the English term, never as "breakEvenRent". */
const tr = (key) => METRIC_DICTIONARY[key]?.[lang()] || METRIC_DICTIONARY[key]?.en || key;

/* The calculator's own summary, in the reader's language. Deliberately the
   figures and their names only — the surrounding explanation stays in English
   because a half-translated argument is harder to trust than an English one. */
const SUMMARY_COPY = {
  /* Says what is translated and no more: it claimed "input labels" while
     half the rail's and every other panel's stayed English. */
  /* "Your deal" was the one card that held every input. The inputs are in
     each section's own column since the calculator was sectioned, and the
     note names them where they are. */
  en: { title:'Summary', note:'The input labels in every section, their evidence grades and the ten risk questions are translated. The section headings, the panels and the longer explanations remain in English.',
        forEvery:'For every ringgit of rent you collect', afterAll:'after every cost modelled here', perMonth:'a month' },
  ms: { title:'Ringkasan', note:'Label input dalam setiap bahagian, gred buktinya dan sepuluh soalan risiko telah diterjemah. Tajuk bahagian, panel dan penjelasan yang lebih panjang kekal dalam bahasa Inggeris.',
        forEvery:'Bagi setiap ringgit sewa yang dikutip', afterAll:'selepas semua kos yang dimodelkan di sini', perMonth:'sebulan' },
  zh: { title:'摘要', note:'各部分的输入项名称、其证据等级与十道风险问题已翻译；各部分标题、面板及较长的说明仍为英文。',
        forEvery:'每收取一令吉租金', afterAll:'扣除此处模型中的所有成本后', perMonth:'每月' },
};

/* ==========================================================================
   SARAWAK ECONOMY WATCH

   A research collection, not a recommended-stock list, and explicitly not a
   list this product asserts.

   The obvious way to build this would be to write out the Sarawak-linked Bursa
   companies from memory — the Kuching conglomerates, the Miri oil services
   names, the Samalaju smelter. That would be inventing the exposure data the
   collection exists to record. Whether a company is incorporated in Sarawak is
   checkable; what share of its order book is Sarawak state contracts, which
   concessions it depends on, how concentrated its state customer base is —
   none of that is in any source this product can reach, and a list of names
   with empty exposure fields dressed as a research collection would be worse
   than no collection.

   So the structure is here and the evidence is the user's to record, against
   any company already in the universe, with the same evidence grades and the
   same refusal to average across incompatible things that the property
   observations use. It fills up as it is researched, and what has not been
   researched reads as absent rather than as zero.
   ========================================================================== */
const SARAWAK_THEMES = [
  { id:'infrastructure', label:'Infrastructure and construction', note:'State and federal works, roads, bridges, water and utilities delivery.' },
  { id:'energy',         label:'Renewable and conventional energy', note:'Hydropower, gas, and the generation and transmission built around them.' },
  { id:'ogservices',     label:'Oil and gas services', note:'Offshore and onshore services to the fields off Sarawak, and the Miri and Bintulu bases.' },
  { id:'ports',          label:'Ports and logistics', note:'Bintulu, Kuching and the river ports, and what moves through them.' },
  { id:'plantation',     label:'Plantations', note:'Oil palm estates and mills within the state.' },
  { id:'timber',         label:'Timber', note:'Licences, concessions and downstream processing.' },
  { id:'materials',      label:'Building materials', note:'Cement, steel and aggregates supplying state construction.' },
  { id:'industrial',     label:'Industrial development and SCORE', note:'Samalaju and the corridor: smelting, processing and the power that supports them.' },
  { id:'consumer',       label:'Tourism and local consumption', note:'Businesses whose revenue follows Sarawak households and visitors.' },
];

/* Every field section 19.2 asks for, each recorded or explicitly not. */
const EXPOSURE_FIELDS = [
  { k:'nature',      label:'Nature of Sarawak exposure', kind:'text' },
  { k:'assets',      label:'Sarawak assets',             kind:'text' },
  { k:'orderbook',   label:'Sarawak contracts and order book', kind:'text' },
  { k:'stateCustomer', label:'State or federal customer exposure', kind:'text' },
  { k:'commodity',   label:'Commodity sensitivity',      kind:'text' },
  { k:'projects',    label:'Major project status',       kind:'text' },
  { k:'concession',  label:'Concession or policy dependency', kind:'text' },
  { k:'concentration', label:'Customer concentration',   kind:'text' },
  { k:'balance',     label:'Balance-sheet capacity',     kind:'text' },
  { k:'liquidity',   label:'Liquidity and free float',   kind:'text' },
  { k:'announcements', label:'Latest relevant announcements', kind:'text' },
];

/* How a record was established, as distinct from what it says.
   ---------------------------------------------------------------------------
   The eleven fields above record the exposure. None of them records where it
   came from, when it was last checked, or whether it is a measured figure or a
   described one — so a record assembled from a company's own annual report and
   a record assembled from memory looked identical, and the collection could
   reach "100% complete" while being entirely unsourced.

   That is the difference between a research collection and a notepad, and it is
   the thing this product claims to be for. A qualitative record with a source
   and a date is worth more than a quantitative one without them. */
const EXPOSURE_META = [
  { k:'sources', label:'Evidence sources', kind:'text',
    hint:'Which document, and where in it. "FY2024 annual report, segment note p.87" can be checked. "Company website" cannot.' },
  { k:'verified', label:'Last verified', kind:'date',
    hint:'The date you last read the source, not the date you wrote the record.' },
];

/* Whether the exposure is measured or described. Both are legitimate; treating
   them as the same thing is not. */
const EXPOSURE_BASIS = [
  { id:'quantitative', label:'Quantitative', note:'A reported figure — a segment revenue, a stated order book, a disclosed customer concentration.' },
  { id:'qualitative',  label:'Qualitative',  note:'Described rather than measured. Legitimate, and must not be read as a number nobody has.' },
  { id:'unstated',     label:'Not stated',   note:'The basis has not been recorded, so the record cannot be read as either.' },
];

const saveExposures = () => store.write('sarawakExposure', State.sarawakExposure);

/* Who can be recorded against a theme.
   ---------------------------------------------------------------------------
   This used to be the research universe alone, which quietly made the Watch
   useless for its own subject: the universe holds SEC filers and illustrative
   Malaysian placeholders, and not one Sarawak company was in it. So the page
   asked the reader to record Sarawak exposure and then offered them Apple.

   The coupling was wrong in principle too. What a company does in Sarawak —
   which ports it operates, which concessions it holds, whose contracts it is
   building against — is a question about the company, not about whether this
   product happens to hold its income statement. Requiring fundamentals before
   exposure can be recorded confuses two independent kinds of knowing.

   So the picker is the union: companies in the universe, plus the Sarawak-
   flagged entries in the instrument registry, which carry identity and price
   but no financial statements. Registry entries are marked as such, because a
   record against one cannot later be cross-read against a scorecard that does
   not exist. */
function sarawakCandidates() {
  const out = [];
  const seen = new Set();
  const reg = instruments?.instruments || [];

  /* Sarawak-flagged registry entries lead: this is the Sarawak Watch, and the
     companies it exists for should not be below Apple in an alphabetical list. */
  reg.filter(i => i.sarawak).forEach(i => {
    const key = `MY:${i.symbol}`;
    if (seen.has(key)) return; seen.add(key);
    out.push({ id:`reg:${i.symbol}`, tk:i.symbol, name:i.name, sarawak:true,
               theme:i.sarawakTheme || null, source:'registry', hasFundamentals:false });
  });

  U.forEach(r => {
    const key = `${r.c.mkt}:${r.c.tk || r.c.code}`;
    if (seen.has(key)) return; seen.add(key);
    out.push({ id:r.c.id, tk:r.c.tk || r.c.code, name:r.c.name, sarawak:false,
               theme:null, source:'universe', hasFundamentals:!!r.c.real });
  });

  return out;
}

/* Completeness against the eleven fields, so a thin record cannot pass for a
   researched one — the same rule the company scores follow. */
function exposureCompleteness(rec) {
  if (!rec) return 0;
  const filled = EXPOSURE_FIELDS.filter(f => String(rec.fields?.[f.k] || '').trim().length > 2).length;
  return Math.round(filled / EXPOSURE_FIELDS.length * 100);
}

/* Sourcing is scored separately and NOT folded into completeness, because they
   answer different questions and averaging them would let a well-sourced thin
   record and a fully-written unsourced one land on the same number. A reader
   deciding whether to trust a record needs both, side by side. */
function exposureSourcing(rec) {
  if (!rec) return { score: 0, missing: ['everything'] };
  const missing = [];
  if (String(rec.sources || '').trim().length < 4) missing.push('no source given');
  if (!rec.verified) missing.push('never verified');
  if (!rec.basis || rec.basis === 'unstated') missing.push('basis not stated');
  return { score: Math.round((3 - missing.length) / 3 * 100), missing };
}

/* A record nobody has looked at for a year is not wrong, but it is old, and on
   an order book or a project status a year is a long time. */
function exposureStale(rec) {
  if (!rec?.verified) return null;
  const days = Math.floor((Date.now() - new Date(rec.verified).getTime()) / 86400000);
  return Number.isFinite(days) ? days : null;
}

/* ==========================================================================
   AREA OBSERVATIONS

   CORRECTED. This header used to say "there is no neighbourhood-level rental
   or transaction dataset for Sarawak — NAPIC would not respond". That was
   wrong, and wrong in the expensive direction: it wrote off a real source on
   the strength of one unanswered enquiry.

   NAPIC publishes Open Sales Data, quarterly Sarawak transaction tables, and
   record-level data through PRISM e-Data, which opened to public access on
   1 February 2026. The true position is narrower and it concerns RIGHTS rather
   than existence: this product may source and analyse that evidence, and may
   not republish records without a licence NAPIC has not yet granted. See
   DATA_LICENCES and the data-sources page.

   RENTS ARE STILL UNPUBLISHED BY ANYONE. NAPIC records transactions, not
   tenancies, so achieved rent and weeks vacant remain things only a person who
   watched them can supply. Listing sites carry asking prices under terms that
   forbid extraction, and asking is not achieved in any case.

   So this register holds two kinds of row: what the reader observed, and — once
   the licence question is settled — what an authority recorded. Both carry a
   licence state saying what may be done with them.

   Three rules make the difference between a dataset and a pile of numbers:

   Asking and achieved are never mixed. A quoted rent and a signed tenancy are
   different facts, and averaging them produces a figure describing neither.

   Every observation carries the evidence grade the rest of the calculator
   already uses, so a figure from a signed tenancy and one remembered from a
   conversation stay distinguishable for as long as they are kept.

   A count is always shown beside a summary. Two observations are two
   observations; presenting their midpoint as an area's rent would be inventing
   the market rate this whole layer exists because nobody publishes.

   It stays in this browser. It is the user's own record, it is not sent
   anywhere, and it carries no redistribution right — the same position as
   every other screen-derived figure in this product.
   ========================================================================== */
/* WHAT CAN BE RECORDED ABOUT A PLACE.
   ---------------------------------------------------------------------------
   `area` says which area field a record's rate is derived against — 'built' for
   floor area, 'land' for the parcel. That distinction is the whole reason
   RM/point and RM/m² can coexist without lying: a shophouse transacted at
   RM900,000 on 4 points of land with 3,000 sq ft of floor is RM225,000 a point
   AND RM3,229 a square metre, and neither figure is the other one converted.

   A management charge is stored as the MONTHLY AMOUNT, not as a rate. Malaysian
   service charges are quoted per square foot per month, the question asked here
   was per square metre, and a register that stores whichever unit was typed can
   answer neither reliably. Storing the charge and the area separately means both
   rates are derived, both are right, and the reader can be shown the one they
   asked for. */
const OBSERVATION_KINDS = [
  { id:'ask-rent',   label:'Asking rent',          unit:'RM/month', family:'rent',  asking:true },
  { id:'let-rent',   label:'Achieved rent',        unit:'RM/month', family:'rent',  asking:false },
  { id:'ask-price',  label:'Asking price',         unit:'RM',       family:'price', asking:true,  area:'built' },
  { id:'sold-price', label:'Transacted price',     unit:'RM',       family:'price', asking:false, area:'built' },
  { id:'land-ask',   label:'Asking land price',    unit:'RM',       family:'land',  asking:true,  area:'land' },
  { id:'land-sold',  label:'Transacted land price',unit:'RM',       family:'land',  asking:false, area:'land' },
  { id:'mgmt-fee',   label:'Management or service charge', unit:'RM/month', family:'cost', asking:false, area:'built' },
  { id:'vacancy',    label:'Weeks vacant',         unit:'weeks',    family:'other', asking:false },
  /* The owner, 1 Nov 2026 (Market pulse, 94-market-pulse.js): how many were listed for sale in an area
     and type on a day, counted by the reader from a search they ran; a count, not a price, so not asking. */
  { id:'listed',     label:'Listings counted',     unit:'listings', family:'count', asking:false },
];
const OBS_BY_ID = Object.fromEntries(OBSERVATION_KINDS.map(k => [k.id, k]));
const EVIDENCE_BY_ID = Object.fromEntries(EVIDENCE.map(e => [e.id, e]));

const saveObservations = () => store.write('observations', State.observations);

/* A SECOND TAB'S RECORDS ARE KEPT, NOT OVERWRITTEN.
   The register's projections are read once, at boot, and every writer saves
   the whole of one: State.observations, State.areaProfiles, State.demand. So
   with the calculator open in one tab and the comparables in another, a
   record added in the first was dropped by the next save in the second —
   written over by a copy read before it existed. The log kept both events,
   so the register then reported its history did not account for its
   records, and the lost record was gone from every page.

   Each tab takes the other's writes as they land: the browser fires
   `storage` in every OTHER tab of this origin when a key changes, and the
   projection is read again. Every writer already starts from State, so
   every save made here afterwards carries the other tab's records. The page
   is not redrawn under the reader — whatever they have half typed in this
   tab stays — and the next thing done here draws from the fresh copy. A
   `null` key is localStorage.clear() in the other tab.

   The same held for the other lists these pages save whole: a Sarawak
   exposure recorded in one tab was dropped by the next Add in another, and a
   report unlocked in one tab was locked again by an unlock in the other —
   the second tab wrote back a list without it. */
const PROPERTY_SHARED_KEYS = {
  observations:          () => { State.observations = store.read('observations', []); },
  areaProfiles:          () => { State.areaProfiles = store.read('areaProfiles', {}); },
  demand:                () => { State.demand = store.read('demand', {}); },
  sarawakExposure:       () => { State.sarawakExposure = store.read('sarawakExposure', []); },
  propertyReportsBought: () => { State.propertyReportsBought = store.read('propertyReportsBought', []); },
  propertyReportLog:     () => { State.propertyReportLog = store.read('propertyReportLog', { month: meterMonth(), ids: [] }); },
  borrowerProfile:       () => rereadBorrower(),
};
window.addEventListener('storage', (e) => {
  if (e.storageArea && e.storageArea !== localStorage) return;
  if (e.key === null) { Object.values(PROPERTY_SHARED_KEYS).forEach(f => f()); return; }
  const k = String(e.key).startsWith('vl.') ? String(e.key).slice(3) : null;
  if (k && Object.hasOwn(PROPERTY_SHARED_KEYS, k)) PROPERTY_SHARED_KEYS[k]();
});
/* A PAGE SHOWN AGAIN FROM THE BACK-FORWARD CACHE READS WHAT WAS SAVED SINCE.
   Back to a page the browser kept resumes it exactly as it was, and nothing
   announces the writes made while it was away: another document in this tab
   made them, and `storage` reaches only the other tabs that are open. The
   calculator came back holding the deal it had before — it showed a price
   of 572000 while 650000 was saved — and the next edit wrote the old deal
   back over the reader's. On a restore the deal, the financing details and
   the lists above are read again, and the page is drawn from them. */
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  const held = () => JSON.stringify([State.deal, State.borrower, ...Object.keys(PROPERTY_SHARED_KEYS).map(k => State[k])]);
  const was = held();
  Object.values(PROPERTY_SHARED_KEYS).forEach(f => f());
  const saved = store.read('deal', null);
  if (saved) {
    saved.holdYears = normHoldYears(saved.holdYears);
    saved.district = dealDistrict(saved.city, saved.district);
    State.deal = saved;
  }
  if (held() !== was) render();
});

/* THE COMPARABLES REGISTER IS THIS, EXTENDED — NOT A SECOND STORE.
   ---------------------------------------------------------------------------
   The obvious way to answer "add a Sarawak comparables register" was a new
   `comparables` key with its own record and its own view. It would also have
   been wrong: this subsystem already keeps asking apart from achieved, and
   asking apart from transacted, already keys to city and district, already
   carries a source class from the same evidence ladder, and already refuses to
   average across kinds. Two stores holding the same evidence would leave the
   calculator choosing which to believe, which is the defect this codebase keeps
   finding in itself.

   So the record gains the fields a comparable needs and the register is a view
   over what was already being collected. Existing rows keep working: every new
   field is optional and absent reads as unrecorded, never as zero.

   WHAT MAKES ONE COUNT

   A figure with no reference to where it came from is a recollection. It can be
   recorded — a half-remembered number is still worth writing down before it is
   lost — but it can never be verified evidence, and the register says which of
   the two it is rather than presenting a list of equals. */
function addObservation(o) {
  const rec = {
    address:'', propertyType:'', sqft:null, sourceRef:'', reviewedBy:'', reviewedAt:'',
    /* Land area is a separate field from built-up, not a reinterpretation of
       it: a shophouse has both and they are different numbers. areaUnit keeps
       whatever the reader typed in, so 4 points comes back as 4 points rather
       than 1,742.4 square feet. */
    landSqft:null, areaUnit:'sqft', landUnit:'point', titleType:'',
    /* The NAPIC transaction shape, so an imported record needs no reshaping and
       a locality can be summarised the way the source actually breaks down.
       licence says what may be DONE with the row, which is a different question
       from evidence, which says how far it should be believed. */
    category:'', subtype:'', tenure:'', licence:'own', sourceName:'',
    ...o,
    id: `obs-${State.observations.length + 1}-${o.date}-${Math.floor(performance.now())}`,
    recordedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };
  recordObservationAdded(rec);
  State.observations = [rec, ...State.observations];
  saveObservations();
  return rec;
}

/* Three states, because "verified" and "recorded" are different claims and a
   register that shows them as one list is not evidence, it is a pile. */
function observationStanding(o) {
  /* FIRST, and deliberately so. A worked-example row is complete in every field
     a real one has, which means every other test below would pass it and hand a
     figure nobody observed the same standing as a transaction someone saw. */
  if (o.sample)
    return { id:'sample', label:'Worked example', tone:'chip chip-bronze',
             why:'Part of the worked example. This figure was invented to demonstrate the tool — there is no property, no document and no transaction behind it. Remove the worked example from the comparables register when you no longer need it.' };
  /* A LOCALITY-LEVEL RECORD (the guided evidence flow, the owner's decision
     of 9 Oct 2026, audit item #6): a figure the reader recorded against a
     locality, with its source and date, and no building. Whatever its
     source, it is never a verified building transaction: checked by the
     reader against its source, or not — said so — and it clears no gate. */
  if (o.scope === 'area') {
    const src = !o.sourceRef || !String(o.sourceRef).trim();
    if (src) return { id:'unsourced', label:'No source recorded', tone:'chip chip-bronze',
      why:'Nothing says where this figure came from, so it cannot be checked by anyone else. It is a note, not evidence.' };
    return o.reviewedBy && String(o.reviewedBy).trim()
      ? { id:'area_checked', label:'Checked by you — locality level', tone:'chip',
          why:`You recorded this against ${o.area || 'a locality'} and checked it against its source${o.reviewedAt ? ` on ${o.reviewedAt}` : ''}. Your record: not a verified transaction of any building, and it lifts no grade.` }
      : { id:'area_unchecked', label:'Not checked — locality level', tone:'chip chip-bronze',
          why:`You recorded this against ${o.area || 'a locality'} with its source, and have not checked it against that source yet. Your record: not a verified transaction of any building, and it lifts no grade.` };
  }
  const ev = evidenceOf(o.evidence);
  if (!o.sourceRef || !String(o.sourceRef).trim())
    return { id:'unsourced', label:'No source recorded', tone:'chip chip-bronze',
             why:'Nothing says where this figure came from, so it cannot be checked by anyone else. It is a note, not evidence.' };
  if (ev.rank < 4)
    return { id:'sourced', label:`Sourced — ${ev.label.toLowerCase()}`, tone:'chip',
             why:'A source is recorded, and the source class is below published or transacted. Usable as context; not enough on its own to lift a grade.' };
  if (!o.reviewedBy || !String(o.reviewedBy).trim())
    return { id:'awaiting_review', label:'Awaiting review', tone:'chip',
             why:'Sourced at a class that could support a grade, but nobody has checked it against the source yet.' };
  return { id:'verified', label:'Verified', tone:'chip chip-ok',
           why:`Sourced, at ${ev.label.toLowerCase()}, and checked against the source by ${o.reviewedBy}.` };
}

/* WHICH RECORDED EVIDENCE ACTUALLY SPEAKS TO THIS DEAL.
   ---------------------------------------------------------------------------
   observationsFor below matches on city and district only, which is right for
   the district panel's summary and far too loose to move a grade. A shophouse
   sale and a condominium sale in the same district would otherwise clear the
   same gate, and a 2019 transaction would count like last month's.

   For anything that changes a grade, a comparable has to be the same property
   type, in the same district, dated inside the window, and VERIFIED — sourced,
   at a class that can carry it, and checked against that source by a named
   person. Everything weaker is reported beside it and clears nothing.

   COMPARABLE_WINDOW_MONTHS is stated on the page rather than buried, because a
   reader is entitled to disagree with it. */
const COMPARABLE_WINDOW_MONTHS = 24;

function comparableSupport(d) {
  const all = State.observations || [];
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - COMPARABLE_WINDOW_MONTHS);

  const matches = all.filter(o =>
    o.city === d.city && o.area === d.district &&
    o.propertyType && o.propertyType === d.propertyType &&
    o.date && new Date(o.date) >= cutoff);

  const pick = (kind) => {
    const rows = matches.filter(o => o.kind === kind);
    const verified = rows.filter(o => observationStanding(o).id === 'verified');
    const vals = verified.map(o => o.value).filter(isNum).sort((a, b) => a - b);
    return {
      all: rows.length, verified: verified.length,
      median: vals.length ? (vals.length % 2 ? vals[(vals.length - 1) / 2]
              : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2) : null,
      lo: vals.length ? vals[0] : null, hi: vals.length ? vals[vals.length - 1] : null,
    };
  };

  const price = pick('sold-price');
  const rent = pick('let-rent');
  /* Excluded by kind, not by accident: an asking figure is what somebody hoped
     for. It is recorded, it is summarised in the district panel, and it never
     supports a grade. */
  const askingSeen = matches.filter(o => OBS_BY_ID[o.kind] && OBS_BY_ID[o.kind].asking).length;

  return {
    windowMonths: COMPARABLE_WINDOW_MONTHS,
    matched: matches.length, askingSeen,
    price, rent,
    hasVerifiedPrice: price.verified > 0,
    hasVerifiedRent: rent.verified > 0,
    /* Where the entered figures sit against what was actually recorded. Null
       when there is nothing to compare against — never zero, which would read
       as "exactly on the median". */
    priceVsMedian: isNum(price.median) && price.median > 0 && isNum(d.price)
      ? (d.price - price.median) / price.median * 100 : null,
    rentVsMedian: isNum(rent.median) && rent.median > 0 && isNum(d.rent)
      ? (d.rent - rent.median) / rent.median * 100 : null,
  };
}

/* THE PRICE GAP (the property decision layer, P2: the subsale evidence model).
   ---------------------------------------------------------------------------
   The asking price set against the value the reader's OWN comparables imply
   — the ones they named for this deal (d.comparableIds), from their
   register — and against the price they negotiated, which is the price the
   model runs on. Never against a market figure: this product holds none for
   Sarawak, and the comparables are named every time the gap is shown.

   Which records can be named: a transacted price of the deal's kind — a
   built property's sale for a building, a land sale for a parcel — in the
   deal's town, and not the worked example's invented rows. An asking price
   is somebody's hope and implies no value. Each named record implies a
   value: its price per square foot of the same kind of area times this
   property's area where both areas are recorded, else its price as
   recorded (said so). The comparable value is the median of those — the
   register's own rule, one unusual record does not move it. */
const PRICE_GAP_KINDS = { residential: 'sold-price', commercial: 'sold-price', land: 'land-sold' };
function dealComparableChoices(d) {
  const kind = PRICE_GAP_KINDS[propertyClassOf(d)];
  return (State.observations || []).filter(o => o && o.kind === kind && o.city === d?.city && !o.sample && isNum(o.value) && o.value > 0);
}
const comparableName = (o) => (o.scope === 'area'
  /* A locality-level record names no building: its kind and its place. */
  ? `${OBS_BY_ID[o.kind]?.label || 'A record'} recorded in ${o.area || townName(o.city)}`
  : [String(o.address || '').trim() || String(o.sourceRef || '').trim() || OBS_BY_ID[o.kind]?.label || 'A record', o.area].filter(Boolean).join(', '));
/* Where a record came from, as it is said beside it wherever it is used:
   its source (the address of a web page, or the document) — "no source
   recorded" where there is none. */
const comparableSource = (o) => (String(o?.sourceRef || '').trim() || 'no source recorded');
/* THE ASKING PRICES THAT CAN BE NAMED, APART (the owner's decision of 9 Oct
   2026: asking and achieved prices are never mixed in one median). An
   asking price of the deal's kind in its town, the reader's own: shown
   beside the comparable value as its own median, never in it. */
const PRICE_ASK_KINDS = { residential: 'ask-price', commercial: 'ask-price', land: 'land-ask' };
function dealAskingChoices(d) {
  const kind = PRICE_ASK_KINDS[propertyClassOf(d)];
  return (State.observations || []).filter(o => o && o.kind === kind && o.city === d?.city && !o.sample && isNum(o.value) && o.value > 0);
}
/* THE ACHIEVED RENTS THAT CAN BE NAMED (P5, the observed comparable rent):
   the reader's own records of a rent actually paid, in the deal's town —
   never an asking rent, which is somebody's hope (the register's rule:
   asking and achieved are never mixed), and never the worked example's
   invented rows. Which of them is comparable to this unit is the reader's
   to say, by naming it; each carries the property type it was recorded
   with, if any. */
function dealRentChoices(d) {
  return (State.observations || []).filter(o => o && o.kind === 'let-rent' && o.city === d?.city && !o.sample && isNum(o.value) && o.value > 0);
}
const medianOf = (xs) => { const v = xs.slice().sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
function priceGap(d) {
  const kind = PRICE_GAP_KINDS[propertyClassOf(d)];
  const askKind = PRICE_ASK_KINDS[propertyClassOf(d)];
  const areaKey = kind === 'land-sold' ? 'landSqft' : 'sqft';
  const ids = Array.isArray(d?.comparableIds) ? d.comparableIds : [];
  const all = State.observations || [];
  const named = ids.map(id => all.find(o => o && o.id === id)).filter(Boolean);
  /* A record named before the class changed, or since removed, is said, not
     used: a land sale does not value a condominium. */
  const used = named.filter(o => o.kind === kind && !o.sample && isNum(o.value) && o.value > 0);
  /* Asking prices named: set apart, with their own median — never in the
     comparable value, which is achieved prices only. */
  const asked = named.filter(o => o.kind === askKind && !o.sample && isNum(o.value) && o.value > 0);
  const notUsed = ids.length - used.length - asked.length;
  const subjectArea = num0(d?.[areaKey]);
  const each = (o) => {
    const area = num0(o[areaKey]);
    const byRate = area > 0 && subjectArea > 0;
    return { id: o.id, name: comparableName(o), price: o.value, date: o.date || null, evidence: o.evidence || null,
      standing: observationStanding(o), area: area || null, source: comparableSource(o), scope: o.scope || null,
      implied: byRate ? o.value / area * subjectArea : o.value, basis: byRate ? 'rate' : 'price',
      rate: area > 0 ? o.value / area : null };
  };
  const comps = used.map(each);
  const askingComps = asked.map(each);
  const value = medianOf(comps.map(c => c.implied));
  const askingValue = medianOf(askingComps.map(c => c.implied));
  const asking = isNum(d?.askingPrice) && d.askingPrice > 0 ? d.askingPrice : null;
  const price = num0(d?.price) > 0 ? num0(d.price) : null;
  const gapOf = (p) => (isNum(p) && isNum(value) && value > 0 ? { amount: p - value, pct: (p - value) / value * 100 } : null);
  return {
    status: !comps.length ? 'no-comparables' : !asking ? 'no-asking' : 'ok',
    kind, askKind, areaKey, subjectArea: subjectArea || null, comps, value, notUsed, askingComps, askingValue,
    asking, askingGap: gapOf(asking), price, priceGap: gapOf(price),
    /* Asking less negotiated: what the negotiation took off, or added. */
    negotiated: isNum(asking) && isNum(price) ? asking - price : null,
  };
}

/* Summarised per area and per kind, never across kinds. Returns the median
   rather than the mean: with a handful of observations one unusual figure
   moves a mean and does not move a median. */
function observationsFor(city, area) {
  /* A district's records, never the city's. With no district this returned
     every record in the town, and the panel headed "What you have recorded —
     null" summarised Kuching as though it were one locality. */
  const rows = area ? State.observations.filter(o => o.city === city && o.area === area) : [];
  const groups = {};
  for (const o of rows) {
    const g = (groups[o.kind] = groups[o.kind] || { kind: OBS_BY_ID[o.kind], values: [], best: null, latest: null });
    if (isNum(o.value)) g.values.push(o.value);
    const rank = EVIDENCE_BY_ID[o.evidence]?.rank ?? 0;
    if (g.best == null || rank > g.best) g.best = rank;
    if (!g.latest || o.date > g.latest) g.latest = o.date;
  }
  for (const g of Object.values(groups)) {
    const v = g.values.slice().sort((a, b) => a - b);
    g.n = v.length;
    g.median = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
    g.lo = v[0] ?? null; g.hi = v[v.length - 1] ?? null;
  }
  return { total: rows.length, groups, rows };
}

/* City-level affordability, stated as city-level. The income series is one
   figure for the whole district, so it cannot distinguish Petra Jaya from Batu
   Kawa, and a band drawn beside per-area points would otherwise read as though
   it could. */
function affordabilityPanel(cityName) {
  if (!sarawakIncome?.districts) return null;
  const series = sarawakIncome.districts[cityName];
  if (!series?.length) return null;
  const latest = series[series.length - 1];
  if (!isNum(latest.median)) return null;

  const card = el('div', { class: 'panel ls-section' });
  card.append(el('h4', { class: 'eyebrow', style: 'margin-bottom:6px' }, `${cityName} district household income`));
  card.append(el('div', { class: 'row', style: 'gap:var(--lg);flex-wrap:wrap' }, [
    el('div', {}, [el('div', { style:'font-size:var(--ls-l2);font-weight:700' }, `RM${latest.median.toLocaleString()}`),
                   el('div', { class:'metaline' }, `median, ${latest.year}`)]),
    el('div', {}, [el('div', { style:'font-size:var(--ls-l2);font-weight:700' }, `RM${latest.mean.toLocaleString()}`),
                   el('div', { class:'metaline' }, `mean, ${latest.year}`)]),
  ]));

  /* A quarter to a third of household income is the conventional sustainable
     range for rent. It is a rule of thumb, not a measurement, and it is the
     only rent-shaped number any source here supports. */
  /* A third, as the sentence and the note below both say. The top was 0.30,
     so Kuching's RM6,741 median read "RM1,690–2,020" where a third is
     RM2,250: a rule stated one way and computed another. */
  const lo = Math.round(latest.median / 4 / 10) * 10;
  const hi = Math.round(latest.median / 3 / 10) * 10;
  card.append(el('p', { class: 'body', style: 'font-size:var(--ls-support);margin-top:10px' },
    `A household on the median here sustains roughly RM${lo.toLocaleString()}–${hi.toLocaleString()} a month in rent.`));
  card.append(el('p', { class: 'metaline', style: 'margin-top:6px' },
    'Derived from published income at a quarter to a third of it — a convention, not a measurement, and not an observed rent. No source consulted carries transacted rents for Sarawak. It describes the whole district, so it cannot tell one area here from another.'));

  if (series.length > 1) {
    const first = series[0];
    const chg = ((latest.median - first.median) / first.median) * 100;
    card.append(el('p', { class: 'metaline', style: 'margin-top:6px' },
      `Median income ${chg >= 0 ? 'rose' : 'fell'} ${Math.abs(chg).toFixed(0)}% between ${first.year} and ${latest.year}.`));
  }
  card.append(el('p', { class: 'metaline', style: 'margin-top:6px' },
    `Source: ${sarawakIncome.source}. Retrieved ${sarawakIncome.retrieved}.`));
  return card;
}

