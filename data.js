'use strict';
/* Waypoint data layer, v2. Only what is true now: build history lives in waypoint/archive (not published).
   This file is PUBLIC on GitHub Pages: no balances, no account details, no purchase history in here.
   Your own figures (departure estimate) come in through Menu → Backup and restore, and stay in the browser. */
const DATA_VERSION='2.0.2';   /* must equal APP_VERSION in app.js: the app warns when only half an update has arrived */
const DATA_STAMP='2027-01-01';
const ECB_STAMP={dfr:2.75,asOf:'2027-01-01',note:'The ECB raised rates to 2.75% on 17 Dec 2026, effective 23 Dec. Its December projections put inflation at 3.1% in 2027, 2.3% in 2028 and 2.0% in 2029.'};
const MMF_SPREAD=-0.08;   /* money-market ETF yield ≈ ECB deposit rate − 0.08 */
const INSURANCE=120;      /* IMG Global, €/month, quoted mid-2026 */
const STALE_DAYS=183;

/* Exchange rates, units per €1. base = the rate the cost ledger was priced at (7–8 Aug 2026; India at your own ₹100 planning rate).
   stamp = ECB reference rates, used until the app has fetched today’s. Dong and lari have no ECB rate and follow the dollar; the Nepalese rupee
   is pegged to the Indian one at 1.6. */
const FX={
  base:{PHP:70.21,THB:38.13,IDR:20585,INR:100,MYR:4.719,JPY:182.64,USD:1.1535,VND:1.1535,GEL:1.1535,NPR:175.8},
  stamp:{asOf:'2026-12-31',PHP:68.035,THB:36.084,IDR:19605.54,INR:99.0043,MYR:4.4245,JPY:172.11,USD:1.0585},
  fetch:['PHP','THB','IDR','INR','MYR','JPY','USD'],
  names:{PHP:'Philippine peso',THB:'baht',IDR:'rupiah',INR:'Indian rupee',MYR:'ringgit',JPY:'yen',USD:'US dollar',VND:'dong (tracked through the dollar)',GEL:'lari (tracked through the dollar)',NPR:'Nepalese rupee (pegged to the Indian rupee)'}
};

/* Instruments in the four mixes. yld = net of fund fee. dur = effective duration in years. mat = plan month index at which it pays out at par
   (index 0 = Dec 2027). roll = months a bought-today holding keeps its yield when there is no mat. */
const INSTRUMENTS={
  mmf:{name:'Money-market ETF',ref:'Xtrackers XEON (LU0290358497) · fee 0.10% · follows the ECB deposit rate',yld:2.67,live:true,dur:0,stamp:'2027-01-01'},
  govt:{name:'Short govt-bond ETF 1–3y',ref:'iShares IBGS (IE00B14X4Q57) · fee 0.10% · gross yield 3.29% (30 Dec)',yld:3.19,dur:1.79,stamp:'2026-12-30'},
  schatz:{name:'German 2y held to maturity',ref:'Bund Schatz · no fee · derived, ±0.05: euro AAA 2y 3.03% (29 Dec) plus 0.05',yld:3.08,dur:1.9,roll:24,stamp:'2026-12-29'},
  ib29:{name:'iBonds Dec 2029',ref:'iShares 29GI (IE000IHURBR0) · investment-grade companies, 401 holdings · fee 0.12% · gross yield 3.82% (30 Dec)',yld:3.70,dur:2.39,mat:24,stamp:'2026-12-30'},
  ib30:{name:'iBonds Dec 2030',ref:'iShares 30IG · investment-grade companies, 351 holdings · fee 0.12% · gross yield 3.95% (30 Dec)',yld:3.83,dur:3.24,mat:36,stamp:'2026-12-30'},
  ib31:{name:'iBonds Dec 2031',ref:'iShares 31IG (IE000I2WYEU9) · investment-grade companies, 332 holdings · fee 0.12% · gross yield 4.09% (30 Dec)',yld:3.97,dur:4.16,mat:48,stamp:'2026-12-30'}
};

/* The four mixes. Ids and weights are unchanged, so a saved plan keeps its choice. {tokens} are filled from your own dials:
   {cash} money market + govt · {zero} that plus Schatz · {p30} {p31} cash at par by Jan 2030 / Jan 2031 · {s:id} one slice. */
const RUNG_RISK='Companies can default: about 0.1–0.2% a year in calm times, 0.42% at the 2002 and 2008 peaks.';
const BLENDS=[
  {id:'safety',name:'Never red',sub:'No large fall in any year. {cash} can be spent within days and the whole pot is cash at par by Jan 2030. The catch: the German 2-year slice must be rolled over in 2029 at a rate nobody knows, so the income is the least certain of the four.',
    mix:{mmf:.12,govt:.17,schatz:.42,ib29:.29},
    why:{mmf:'First cash out. Never shows a loss, and its yield rises with the ECB.',
      govt:'Usually rises in a stock-market crash, so you sell high when everything else is cheap.',
      schatz:'The safe core. Pays back at par on a fixed date with no fee and no credit risk, then has to be rolled over.',
      ib29:'The yield engine. Any dip closes by December 2029, then it pays out {s:ib29}. '+RUNG_RISK}},
  {id:'target3',name:'Cash + ladder',sub:'Crash money plus one payout a year. {cash} is instantly liquid, with {s:schatz} of German 2-year paper behind it. Cash at par: {p30} by Jan 2030, {p31} by Jan 2031. Pick this if crash money must be spendable without looking at a price.',
    mix:{mmf:.05,govt:.12,schatz:.12,ib29:.20,ib30:.25,ib31:.26},
    why:{mmf:'The checking account. Smooths the quarterly payouts into monthly spending.',
      govt:'First crash money: tends to rise in the panic you would use it in.',
      schatz:'Second crash money. It now yields a little less than the govt ETF, which also holds Italian, French and Spanish paper. You pay that for a fixed payout date and no fee.',
      ib29:'First rung: {s:ib29} at par around 1 Jan 2030. '+RUNG_RISK,
      ib30:'Second rung: {s:ib30} at par around 1 Jan 2031, a year before the default plan end.',
      ib31:'Third rung: {s:ib31} at par around 1 Jan 2032. Kept small, because this mix pays a little yield for earlier cash.'}},
  {id:'allig',name:'Ladder',sub:'One payout a year, little cash. {cash} is liquid, then {p30} at par by Jan 2030 and {p31} by Jan 2031. From the end of 2029 something turns into cash every 12 months, so a later surprise is met by waiting, not by selling at a bad price. Before that you have only the cash part.',
    mix:{mmf:.08,govt:.07,ib29:.27,ib30:.28,ib31:.30},
    why:{mmf:'The checking account, and the first euros out.',
      govt:'The one slice that tends to rise in a crash, kept small on purpose.',
      ib29:'First rung and working crash money. Sold today in a severe crash it might lose about 3–4%, less each year. Pays {s:ib29} around 1 Jan 2030. '+RUNG_RISK,
      ib30:'Second rung: {s:ib30} at par around 1 Jan 2031, which makes an early house purchase as easy to fund as one on time.',
      ib31:'Third rung: {s:ib31} at par around 1 Jan 2032, at the highest yield of the six.'}},
  {id:'deploy',name:'Long ladder',sub:'The most yield inside a ladder. Only {cash} of cash, {p30} at par by Jan 2030 and {p31} by Jan 2031; the rest stays locked to the end of 2031. Pick this if you are sure you will not need the pot early.',
    mix:{mmf:.06,ib29:.18,ib30:.25,ib31:.51},
    why:{mmf:'A float for living costs, not crash money.',
      ib29:'First rung and the only crash money: {s:ib29} around 1 Jan 2030. Selling it early in a crash costs a few percent. '+RUNG_RISK,
      ib30:'Second rung: {s:ib30} at par around 1 Jan 2031.',
      ib31:'The lock: {s:ib31}, about half the pot, paying out around 1 Jan 2032.'}}
];
const BROKERS=[
  {n:'IBKR',v:'ok',glyph:'✓',word:'survives the move',d:'Already open. Keeps clients who move abroad and can hold bonds. Change your country of residence there once it has really changed.'},
  {n:'ING',v:'ok',glyph:'✓',word:'stays open',d:'Your everyday bank and the account crypto proceeds go to. Living abroad costs a monthly surcharge. It may end the relationship without giving a reason, which is why a backup bank is still an open choice in Path.'},
  {n:'DEGIRO',v:'bad',glyph:'✕',word:'ends when you leave',d:'Works with a list of supported countries. Move or sell what you hold there before you deregister; there is a step for it in Path.'}
];
const COUNTRIES=[
  {cc:'PH',n:'Philippines',f:'🇵🇭',roles:['anchor','live'],stamp:'2026-07-19',primary:true,visa:40,maxstay:'36 months in one stay, no border runs needed',cur:'PHP',
    checked:{ok:'The 0% tax text (tax code section 23), SRRV terms, 30 days visa-free with onward ticket, extension at the BI, crypto data exchange from 2028.',open:'36-month ceiling (secondary source only), ACR I-Card rule, and whether a bill to tax private crypto gains is pending: none found, search not exhaustive.'},
    col:{f:737,n:1250,city:'5 places costed',conf:'med',verified:true,note:'Your costed figure is the mean of the five places below, without insurance. The comfort figure is a guide estimate. Manila costs more, the provinces less. Where no workspace is costed you rely on room wifi, so test it before you commit.'},
    places:[
      {name:'Cebu',sub:'pool+gym 1BR condo',f:827,conf:'med',verified:true,pool:true,note:'Regular 1BR condo with pool and gym, about 15 minutes out, with mainland beef supply. Rent about €280 a month even in the Dec–Jan high season; longer contracts are likely cheaper. The priciest Philippine place here.'},
      {name:'Siquijor',sub:'lean beach island',f:765,conf:'med',verified:true,note:'No pool, gym or workspace is costed: you work on room and café wifi. Island wifi can be weak; if it disappoints, you pay for internet and a seat on top. Rent about €300 in a thin market. Beef comes in on ferry runs to Dumaguete.'},
      {name:'Valencia / Dumaguete',sub:'lean, mainland-priced',f:812,conf:'med',verified:true,note:'Real supermarkets, mainland beef, no coworking premium and an immigration (BI) office in town for visa extensions. Rent about €360 a month; longer contracts are likely cheaper.'},
      {name:'Iloilo City',sub:'real mid-sized city',f:680,conf:'low',verified:true,note:'City of about 460,000 with strong food and culture, very safe, English widely spoken. A coastal city, not a beach town: real beaches need a short ferry to Guimaras. Rent about €280. Fish is the easy protein; beef costs more.'},
      {name:'Roxas City',sub:'Seafood Capital, small city',f:603,conf:'low',verified:true,beefMix:true,note:'The cheapest Philippine place here. Small city of about 180,000 on Panay with very cheap fish, pork and chicken, and a beach in town. Beef is not the staple. Rent about €250 is an aggregator estimate, so treat it as a floor.'}],
    stay:'30 days visa-free, then extend at the Bureau of Immigration, up to about 36 months without leaving. You need an ACR I-Card past 59 days, an exit clearance after 6 months and an annual report between 1 Jan and 1 Mar. The SRRV retirement visa is optional: from age 40, with a deposit of $50,000 without a pension ($30,000 from 50).',
    work:'Foreign-source coaching income is taxed at 0%. Work you perform while in the Philippines counts as Philippine-source, taxed up to 35%.',
    anchor:{verdict:'your primary base: 0% on foreign-source gains at any residency status',
      coach:'0% on foreign-source income, up to 35% on days worked in the Philippines.',
      off:'0% on foreign-source gains for a foreigner, resident or not. That covers crypto sold Kraken to ING, and bringing the money into the Philippines to live on does not change it. Past 180 days you count as a resident alien; the 0% stays.',
      gates:['One open question: whether a sale you click while in the Philippines counts as Philippine-source. Clicking from Singapore, Hong Kong or Dubai is a useful hedge, a preference and never a requirement.',
        'Coaching you perform on Philippine soil is Philippine-source: perform and bill it elsewhere, or accept up to 35% on those days.']}},
  {cc:'GE',n:'Georgia',f:'🇬🇪',roles:['anchor','live'],stamp:'2026-07-16',visa:0,maxstay:'365 days per entry; near-indefinite with a cheap yearly border hop',cur:'GEL',
    checked:{ok:'work permit rule for self-employed foreigners in force; health insurance required to enter; one year visa-free; the 0% crypto ruling (Decision 201).',open:'The 1% regime, remote work for foreign clients.'},
    col:{f:1185,n:1350,city:'Tbilisi',conf:'med',verified:true,note:'Costed for a stay of about 6 months: plain 1BR with no pool or gym, mostly working from home. Beef and groceries are at European levels, eating out twice a day is dear and winter gas heating spikes the bill. The comfort figure is a guide estimate.'},
    stay:'365 days visa-free on an EU passport, renewable with a border run. You need health and accident insurance to enter. Being there 183 days in any 12 months makes you tax resident. Running a sole trade from Georgia needs a work permit.',
    work:'Sole trader with Small Business Status pays 1% on turnover up to 500,000 GEL (about €170k). Consultancy is excluded, so coaching classed as consulting pays 20% on work done in Georgia. Since 1 Mar 2026 you also need a work permit, then a residence permit.',
    anchor:{verdict:'0% on crypto gains, but working there now needs a permit',
      coach:'1% if you get the work permit and your work qualifies; otherwise 20%.',
      off:'0% under a 2019 Finance Ministry ruling that treats an individual’s crypto gains as foreign-source. Sell Kraken to ING.',
      gates:['Have a local advisor confirm that your coaching is not classed as consulting before you count on the 1%.',
        'Get the work permit before you work there. Ask the advisor whether online work for clients abroad needs it too; that is unclear.']}},
  {cc:'TH',n:'Thailand',f:'🇹🇭',roles:['anchor','live'],stamp:'2026-07-19',visa:26,maxstay:'30 days visa-free; on the DTV 180 days per entry plus 180 more, for 5 years',cur:'THB',
    checked:{ok:'30 days visa-free since 15 Sep 2026; remittance relaxation not in the Royal Gazette (6 Dec 2026).',open:'New DTV application rule (one secondary source), bank refusals, crypto exemption (headlines only).'},
    col:{f:657,n:1400,city:'Chiang Mai',conf:'med',verified:true,colAnchor:true,note:'The headline follows Chiang Mai, not the mean of the three places: condo in a building with a resident coworking room, without insurance. The islands cost far more, mostly for a desk. Bangkok is about 15–20% dearer. The comfort figure is a guide estimate.'},
    places:[
      {name:'Chiang Mai',sub:'your anchor city · condo + coworking',f:657,verified:true,pool:true,note:'Condo with pool, gym and a coworking room, for example a dcondo building in Suthep or Fa Ham; rent about €260. Expect a kitchenette with induction only, so check the unit. Smog season from Jan to Apr is a real cost.'},
      {name:'Koh Phangan',sub:'wellness island + coworking',f:1175,verified:true,beefMix:true,note:'About 79% dearer than Chiang Mai: tight rents around Srithanu and Haad Yuan, higher power bills and a coworking membership. Imported beef is dear, so chicken and fish do the work. Srithanu is a yoga and coaching hub.'},
      {name:'Koh Lanta',sub:'quiet beach island',f:1100,verified:true,beefMix:true,note:'About 67% dearer than Chiang Mai, cheaper and quieter than Phangan. The KoHub coworking membership doubles as your reliable internet. Imported beef is dear, so chicken and fish do the work.'}],
    stay:'DTV: 5 years, 180 days per entry plus a 180-day extension, about 10,000 THB, show 500,000 THB. Reportedly you can apply only in your home country, with a police certificate: confirm with the Thai embassy in The Hague before you leave. Savings often have to be there for about three months. LTR needs $80k a year.',
    work:'Work you perform while in Thailand is Thai-source and taxed at 5–35%, whether or not you bring the money in. The DTV allows the stay; it gives no tax exemption. Enforcement on nomads is thin.',
    anchor:{verdict:'backup base and possible home: 0% if the sale money stays outside Thailand',
      coach:'5–35% on work performed in Thailand.',
      off:'Sell Kraken to ING and bring none of it into Thailand: 0%, even if you are resident (180+ days in a calendar year). Unremitted foreign income stays off your Thai return; keep proof. Cleanest is under 180 Thai days in the sale year. Thai-licensed exchanges are exempt to 31 Dec 2029.',
      gates:['Cash and card spending in Thailand from the proceeds account count as bringing money in. Keep proceeds separate and live on other money. Remitting later is still taxed if earned while resident.',
        'As a resident, living money you bring in is taxable too, with a return due each March above the 60,000 THB threshold.',
        'A relaxation of the remittance tax is still a draft. Do not plan on it.',
        'Banks often refuse a DTV holder; it depends on the branch. Check on the ground.',
        'Thailand blocks some unlicensed foreign exchanges. Check that Kraken still loads from inside the country.']}},
  {cc:'CZ',n:'Czechia',f:'🇨🇿',roles:['anchor','live'],stamp:'2026-07-16',visa:0,maxstay:'Unlimited (EU freedom of movement)',cur:null,out:true,
    checked:{ok:'flat tax band 1 is CZK 9,661 a month in 2027.',open:'Whether the CZK 40M cap still covers crypto, the small-sale limit, the flat-tax revenue ceiling.'},
    col:{f:1200,n:1700,city:'Prague',conf:'high',note:'Guide estimate only; Brno is about 15% cheaper. Ruled out as a base.'},
    stay:'EU: unlimited. Report to the Foreign Police within 30 days.',
    res:'⚠ A permanent home available to you with intent to stay makes you resident from day 1; the 183-day count is only the second test. Passing through, keep no flat at your disposal.',
    work:'Trade licence plus flat tax band 1: CZK 9,661 a month in 2027, covering income tax, social and health insurance, up to about CZK 1.5M revenue. The simplest regime on the list.',
    anchor:{verdict:'EU option, ruled out: 0% only on lots held 3+ years',
      coach:'One flat monthly payment of CZK 9,661 covers tax and insurance.',
      off:'0% on lots held over 3 years. The clock runs per lot and restarts with every sale and rebuy, so it only fits lots that were never traded. Source-based regimes (Philippines, Thailand, Georgia) do not have that problem.',
      gates:['Trading history, not the year you first bought, decides which lots qualify. Lots bought in 2026 qualify from 2029. A lot-by-lot Koinly report shows what is clean.']}},
  {cc:'VN',n:'Vietnam',f:'🇻🇳',roles:['live'],stamp:'2026-08-16',visa:7,maxstay:'45 days visa-free or 90 days on an e-visa per entry',cur:'VND',
    checked:{ok:'45 days visa-free to 14 Aug 2028, 90-day multi-entry e-visa, APEC 2027 (headlines).',open:'Visa fees, overstay fines, the lease residency rule.'},
    col:{f:724,n:1100,city:'2 places costed',conf:'med',verified:true,note:'Your costed figure is the mean of Da Nang and Phu Quoc, without insurance: regular 1BR, no pool or gym. The visa line assumes a yearly mix of visa-free entries and e-visas. The comfort figure is a guide estimate.'},
    places:[
      {name:'Da Nang',sub:'mainland coast · the VN anchor',f:693,conf:'med',verified:true,note:'Mainland coastal city. Rent about €270 a month even in the Dec–Jan high season; longer contracts are likely cheaper. The local-travel line may be a little low.'},
      {name:'Phu Quoc',sub:'Gulf island · relaxation-first · APEC build-out 2027',f:755,conf:'low',verified:true,note:'⚠ Hosts APEC in Nov 2027, so expect building works; Dec 2027 to Apr 2028 is the first clean stay. Wet season runs Apr–Nov. Base is Duong Dong, rent about €240. No workspace is costed: if wifi fails you pay extra.'}],
    stay:'45 days visa-free per entry for Dutch citizens until 14 Aug 2028, for tourism, which is the soft spot in a long stay. Or a 90-day multiple-entry e-visa for about $50. Overstaying can cost up to about 40M VND.',
    res:'⚠ Not only days: 183+ days or a long enough lease can make you tax resident on worldwide income. Leases across several places add up, and hotels and guesthouses count. Keep stays and leases short, and sign no long lease in a sale year.'},
  {cc:'KH',n:'Cambodia',f:'🇰🇭',roles:['live'],stamp:'2026-07-16',visa:28,maxstay:'Indefinite with a yearly E-class extension, no border runs',cur:'USD',
    checked:{ok:'20% capital gains tax live, real estate deferred to 2029; Thai land border advice.',open:'E-class extension terms and price, the abode residency test, the onshore crypto banking ban.'},
    col:{f:811,n:1150,city:'Siem Reap',conf:'med',verified:true,note:'Costed for Siem Reap without insurance: regular 1BR outside the centre, no pool or gym. The comfort figure is a guide estimate for Phnom Penh. This is the most thinly sourced figure of the costed set.'},
    stay:'Ordinary E-class visa on arrival, then extensions of 1 to 12 months, about $300 a year through an agent. The Thai land border is closed, and the UK advises against all but essential travel within 20 km of it.',
    work:'Non-residents pay tax on Cambodian-source income only. Residents are taxed on worldwide income.',
    res:'⚠ Residency follows your home, not only days: a principal place of abode makes you resident and puts worldwide gains under the 20% tax. Hotels and short lets are fine. Keep no Cambodian home in a sale year.',
    demoted:'Not a base: the 20% capital gains tax is live since 1 Jan 2026 and hits residents worldwide. Only the real estate part is put off, to 1 Jan 2029. Crypto banking is banned onshore. Passing through as a non-resident is fine.'},
  {cc:'ID',n:'Indonesia',f:'🇮🇩',roles:['live'],stamp:'2026-07-20',visa:28,maxstay:'180 days, then you must leave',cur:'IDR',
    checked:{ok:'30-day visa on arrival, extendable once by 30 days.',open:'C-type visit visa (prior knowledge only), the 180-day maximum, the residency intent test.'},
    col:{f:718,n:1075,city:'5 places costed',conf:'med',verified:true,note:'Mean of the five places below, long-term local rents, no pool or gym, without insurance. Bali’s Hindu areas eat pork, chicken and fish, with dear imported beef; Christian Lake Toba has cheap beef and buffalo. Amed and Lovina have no workspace priced, so they read low.'},
    places:[
      {name:'Tuk Tuk (Lake Toba)',sub:'cheapest in Indonesia · Batak Christian',f:509,conf:'med',verified:true,note:'Highland lake island with cheap beef, buffalo and lake fish. No fibre: you rely on mobile data, so test the room first. Rent about €200 for a guesthouse-grade room, negotiated on the ground. Remote exit via Medan and a ferry.'},
      {name:'Amed',sub:'cheapest Bali coast · Hindu',f:674,conf:'med',verified:true,beefMix:true,note:'Remote freediving and fishing village in north-east Bali; fish is the main protein. Village wifi is about 8 Mbps, so you work on 4G. Rent about €250 in a thin market, with few cafés.'},
      {name:'Lovina (North Bali)',sub:'budget-quiet north coast · Hindu',f:708,conf:'med',verified:true,beefMix:true,note:'Quiet north coast, cheaper than Ubud and Sanur. No guaranteed fibre, but 4G is solid; check the house line. The airport is about 2.5–3 hours away, which makes visa exits dearer. Rent about €300.'},
      {name:'Ubud',sub:'wellness/coworking hub · Hindu',f:813,conf:'med',verified:true,beefMix:true,note:'Bali’s wellness and coworking hub with video-grade Biznet fibre. The premium café-work scene is what moves your costs. Rent about €300.'},
      {name:'Sanur',sub:'mature beach town · Hindu',f:884,conf:'med',verified:true,beefMix:true,note:'The priciest Indonesian place here: flat, walkable family and retiree town with full fibre and Denpasar airport on the doorstep, so visa exits are easy. Rent about €400.'}],
    stay:'30-day visa on arrival plus one 30-day extension. For longer stays you do visa runs or get a C-type visit visa.',
    res:'⚠ Not only days: 183+ days, or being there with intent to reside (long-term housing, a KITAS permit), can make you resident. Visa-run tourism is fine; do not sign a year lease.'},
  {cc:'IN',n:'India',f:'🇮🇳',roles:['live'],stamp:'2026-07-19',visa:12,maxstay:'Plan 90 days a visit, at most 180 per calendar year, under 182 per tax year',cur:'INR',
    checked:{ok:'e-Tourist 90 days per visit (government text of 2019) and 180 days per calendar year; 182-day residency test unchanged.',open:'The foreign-income rule for new residents, FRRO rule, 30% rate.'},
    col:{f:733,n:1100,city:'6 places costed',conf:'med',verified:true,note:'Mean of the six places below, without insurance: lean studio, no pool or gym, goat and other local protein since beef is mostly banned. Inland spiritual towns are much cheaper than the Goa and Kerala beaches. The comfort figure is a roomier estimate.'},
    places:[
      {name:'Tiruvannamalai',sub:'spiritual · cheapest in India',f:583,conf:'med',verified:true,beefMix:true,note:'The deepest year-round spiritual community (Ramana and Arunachala satsang). Weak wifi but a strong mobile signal, hot, no beach. Best from Nov to Feb.'},
      {name:'Dharamkot',sub:'Himalayan meditation hub',f:685,conf:'med',verified:true,beefMix:true,note:'Vipassana, Tibetan and seeker community with the best coworking (VOID Life, NomadGao). Cool at about 2000 m, no beach. Go in spring or autumn, not deep winter.'},
      {name:'Mysore',sub:'Ashtanga capital',f:592,conf:'med',verified:true,beefMix:true,note:'Inland. Gokulam yoga schools, serious daily practice, good meat supply, mild all year. The Ashtanga lineage is in transition since Sharath Jois died in Nov 2024.'},
      {name:'Arambol',sub:'Goa beach + healing scene',f:819,conf:'med',verified:true,beefMix:true,note:'The one beach town with a real grassroots healing and coaching scene: drum circle, ecstatic dance, breathwork, teacher trainings. Weak village wifi. Season runs Nov to Mar.'},
      {name:'Varkala',sub:'Kerala cliff beach',f:817,conf:'med',verified:true,beefMix:true,note:'Red-cliff beach with the best diet fit: daily fish, and beef is legal in Kerala. More wellness tourism than deep community. Weak wifi; Fort Kochi is the fallback.'},
      {name:'Assagao',sub:'best wifi (priciest)',f:902,conf:'med',verified:true,beefMix:true,note:'Leafy North Goa village with the best wifi (about 95 Mbps), NomadGao coworking and good meat and fish. No beachfront; ride to the beaches. Rent about €320 even in the Dec–Jan high season.'}],
    stay:'e-Tourist visa: 90 days max per visit. The Hague embassy page still says 60, which looks like an older scheme, so check what your grant says. The 1 and 5 year visas cap you at 180 days per calendar year. A stay of 4–5 months means leaving in between. No registration under 180 continuous days.',
    work:'Work you perform while in India is India-source and taxed progressively. As a non-resident only your India days are in scope. Perform and bill elsewhere where you can.',
    avoid:'⚠ Never become resident. 182+ days in a tax year (Apr–Mar), or 60 days with 365 in the prior 4 years, does it. Crypto is taxed at 30% + cess. A first-time resident’s foreign income is usually outside Indian tax, but where a crypto gain arises is unsettled. Visiting yearly, average about 90 days.'},
  {cc:'MY',n:'Malaysia',f:'🇲🇾',roles:['live'],stamp:'2026-07-19',visa:5,maxstay:'90 days visa-free; about 9–12 months with resets before scrutiny',cur:'MYR',
    checked:{ok:'90 days visa-free, arrival card within 3 days before arrival.',open:'Health declaration from 2027 (title only), MM2H and DE Rantau terms, the foreign-income exemption.'},
    col:{f:669,n:1300,city:'Penang',conf:'med',verified:true,note:'Costed for Penang without insurance: a private co-living room with utilities, wifi, workspace and full kitchen, rent about €300, on 1-month stays. A condo would need separate coworking. No yearly smog season. The comfort figure is a guide estimate for Kuala Lumpur.'},
    stay:'90 days visa-free. Passport valid 6 months past departure and an onward ticket. File the digital arrival card (MDAC) within 3 days before arrival; from 2027 it adds a health declaration.',
    demoted:'Not a base: the MM2H Silver visa wants a $150k deposit plus a property purchase of RM600k, which locks up your capital, and the nomad visa needs $60k a year outside tech. Tax is fine: no gains tax for non-traders, foreign income exempt to 2036.'},
  {cc:'SI',n:'Slovenia',f:'🇸🇮',roles:['live'],stamp:'2026-07-14',visa:0,maxstay:'Unlimited (EU freedom of movement)',cur:null,out:true,
    checked:{ok:'the 25% crypto tax bill was withdrawn in Nov 2025; no later law found.',open:'Whether a crypto tax is in force now (status disputed), the residency tests, the cost estimate.'},
    col:{f:1450,n:2000,city:'Ljubljana',conf:'med',note:'Guide estimate only, and the highest on the list. Ruled out as a base on cost.'},
    stay:'EU: unlimited.',
    res:'⚠ A permanent home or your centre of life there can make you resident below 183 days.',
    demoted:'Ruled out on cost. A planned 25% crypto tax was withdrawn in Nov 2025 and no later law was found, but its status is disputed, so do not count on 0%.'},
  {cc:'JP',n:'Japan',f:'🇯🇵',roles:['live'],stamp:'2026-07-20',visa:0,maxstay:'90 days per entry, hard cap; about 180 days a year at most',cur:'JPY',
    checked:{ok:'90-day cap, and no extension for Dutch passports.',open:'Nomad visa terms, share-house prices, Kraken restriction.'},
    col:{f:835,n:1900,city:'2 places costed',conf:'med',verified:true,note:'Mean of the two places below, without insurance. Housing is an all-in share house, about €300, the realistic option on a tourist stamp; stock at that price is in the commuter belt. Kitchen queues make eating out practical. Costs move with the yen. The comfort figure is an estimate.'},
    places:[
      {name:'Osaka',sub:'Kansai hub · share-house block',f:832,conf:'med',verified:true,note:'Flat and bikeable, with Kyoto, Nara and Kobe as day trips. Share house about €300 on a 3-month contract. A one-off fee of about ¥30,000–50,000 can wreck a short stay: compare the 3-month total.'},
      {name:'Fukuoka',sub:'calmer · closest to Asia',f:837,conf:'med',verified:true,note:'Calmer than Osaka and closest to the rest of Asia for cheap exit flights. Share house about €300 on a 3-month contract. Costs almost the same as Osaka, so pick on what you want nearby.'}],
    blocks:'90-day blocks',
    stay:'90 days per entry, hard cap: the Netherlands is not on the extension list. The nomad visa needs ¥10M a year and is out of reach. Plan on quarterly blocks; immigration looks hard at repeated re-entries.',
    res:'⚠ Not only days: a domicile in Japan (your centre of life) can make you resident below any day count. Short lets in blocks are fine; keep no standing apartment.',
    note:'Kraken is restricted in Japan, so it is never a place to sell from. You are learning Japanese and will visit regardless.'},
  {cc:'NP',n:'Nepal',f:'🇳🇵',roles:['live'],stamp:'2026-08-07',visa:38,maxstay:'150 days per calendar year across all entries, not per entry',cur:'NPR',
    blocks:'150 days/calendar year',
    checked:{ok:'the 150-day yearly cap, visa and extension fees and the daily late fine.',open:'Study visa terms, crypto ban, residency tests, no NL tax treaty.'},
    col:{f:447,n:1000,city:'2 places costed',conf:'med',verified:true,note:'Mean of Kathmandu and Pokhara, without insurance. It covers only the months you can be there, at most five a year. It likely reads low: household and local-travel costs are thinly sourced. The comfort figure is an estimate.'},
    places:[
      {name:'Kathmandu',sub:'the whole valley as ONE location',f:465,conf:'med',verified:true,note:'Boudha, Patan and the valley. Furnished monthly studio about €230. Rangjung Yeshe Institute in Boudha teaches Buddhist philosophy in English. Winter air is bad: be elsewhere Dec–Mar. The country’s best hospitals are here.'},
      {name:'Pokhara',sub:'Lakeside · outside the valley bowl',f:429,conf:'med',verified:true,note:'Walkable Lakeside, apartment about €210 a month. Exit flights cost more than from Kathmandu. Do not assume cleaner air, especially in the Mar–Apr fire season. Teaching hospital, Goenka meditation centre.'}],
    stay:'Visa on arrival: 15, 30 or 90 days for about $30, $50 or $125, multiple entry. Extensions about $3 a day, minimum 15 days; overstay about $5 a day. The 150-day cap resets 1 Jan, so a stay over New Year uses two allowances. Going past it takes a study visa.',
    work:'Coaching you perform in Nepal is Nepal-source in principle. Bill and perform elsewhere where you can, and do not set up a settled base.',
    res:'⚠ Three tests: 183+ days in any 365, government posting, or a normal place of abode, which has no day limit and turns on where your economic life sits. A long lease plus a centre of life can bite.',
    avoid:'⚠ Never a sale venue or a base. Crypto trading and holding are illegal in Nepal, with fines and prison, and residents are taxed on worldwide income. The Netherlands has no tax treaty with Nepal, so no tie-breaker helps if both claim you.',
    note:'Long stays really work only in Kathmandu and Pokhara: monthly rentals, good hospitals, fibre and an English-speaking scene are there. Treat other places as short practice trips.'},
  {cc:'SG',n:'Singapore',f:'🇸🇬',roles:['hub'],stamp:'2026-07-16',hub:{wb:650,wm:1100,note:'Execution venue, no capital gains tax. Food and transport are cheap; a cheap bed is the hard part.'}},
  {cc:'HK',n:'Hong Kong',f:'🇭🇰',roles:['hub'],stamp:'2026-07-16',hub:{wb:600,wm:1500,note:'Execution venue, no capital gains tax. Best food value, worst hotel value.'}},
  {cc:'AE',n:'Dubai',f:'🇦🇪',roles:['hub'],stamp:'2026-07-16',hub:{wb:400,wm:1200,note:'Execution venue, no capital gains tax. Cheapest budget hub, but extras are brutal.'}}
];
/* Agenda. due = one date, dues = published list, prinsjesdag = computed. No date = standing check. lede always shows, d opens on tap. */
const MONITORS=[
  {k:'ecb',dues:['2027-02-04','2027-03-18','2027-04-29','2027-06-10','2027-07-22','2027-09-09','2027-10-28','2027-12-16'],t:'ECB decision: refresh the yields after it',lede:'Your mix pays {m} a month at today’s dials. Every stamp is a quote, not a lock, until you buy.',
    d:'Between 18 and 30 December the fund yields rose by 0.01–0.06 points. The euro AAA curve is almost flat: 1y 3.00, 2y 3.03, 3y 3.02, 4y 3.03, 5y 3.06 on 29 Dec. What your rungs pay above that is credit risk, and that premium widened in the autumn. The ECB expects 3.1% inflation in 2027, so the first year earns little after inflation; it expects 2.3% and 2.0% after that. Not available on 1 Jan: the AAA curve for 30 and 31 December, and a quoted price for the German 2-year.'},
  {k:'sell',due:'2027-02-15',step:'n27h',t:'Decide: sell before the scaffolding, or after the works',lede:'Later than mid-February and the spring route no longer fits before the scaffolding in early May.',
    d:'Have three things by then: two prices from an estate agent, an honest look at whether the flat is ready for photos, and the latest works schedule for your tower. From about March there is also a first test of the price gain: the land registry will show what renovated flats in the first two towers sell for.'},
  {k:'tax26',due:'2027-04-30',step:'n27c',t:'2026 income tax return: in before 1 May',lede:'Opens 1 March. Filed before 1 May, you normally pay no interest, and the bill can be settled before you leave.',
    d:'The Belastingdienst charges interest from 1 July when it receives the return on or after 1 May, or when it has to correct it. You have paid nothing in advance for 2026, so expect one bill for the whole year. Settling it before departure means one Dutch loose end less.'},
  {k:'prins',prinsjesdag:true,t:'Prinsjesdag: read it before you fix the departure date',lede:'Sell before the scaffolding and you are already gone. Sell after the works and it lands about three months before you leave. It can bring the exit levy, next year’s box 3 figures and the start date of the new system.',
    d:'Three things to read that day. (1) The exit levy for very wealthy people that parliament asked for in November 2026. There is no text, threshold or date yet; the question is whether it could reach someone who leaves now. (2) The box 3 figures for the coming year. (3) The start of the new box 3, if the royal decree has not set it by then. If you are already gone, only the first can matter. The cabinet has also promised a letter on box 3 in spring 2027.'},
  {k:'safe',due:'2027-12-31',step:'x5',t:'Clean exit line: deregistered before 1 Jan 2028',lede:'A soft line with one trap: do not be registered here on 1 January 2028 with the house money already invested.',
    d:'The trap: box 3 looks at what you own on 1 January. At the 2027 rates, {p} in bond funds on that day costs about {b3} for every month you stay registered after it. So either leave before New Year, or let the transfer fall after 1 January; your own home does not count. Otherwise slipping into 2028 only means some extra months of the old tax on what you already had. Leave in 2027 and nothing in the new box 3 law can reach you. The cabinet called a start on 1 Jan 2028 not feasible and plans 1 Jan 2029, but the law itself leaves the date to a royal decree, so 2028 is very unlikely, not impossible. 2028 is one more year of the old deemed return if three things hold: no decree starts the new system that year, no exit levy catches you, and nobody raises the 2028 figures. Prinsjesdag 2027 should answer all three. If 2028 is switched on after all, be gone before it starts: from then on, leaving counts as selling your bond funds.'},
  {k:'box3',t:'New box 3: law, but without a start date',lede:'Planned for 1 Jan 2029. The law leaves the date to a royal decree. None found as of 1 Jan 2027.',
    d:'Passed on 15 Dec 2026 and published as Staatsblad 2026, 488 and 489. Once it starts, a Dutch resident pays tax on actual returns, and leaving the country counts as selling foreign real estate and all financial instruments, bond funds included. Crypto would be taxed on each year’s change in value, with tax on sale intended for 2030. What a non-resident can be taxed on has not changed: Dutch real estate, rights to it, and profit rights in a Dutch-run business. Bank money, securities and crypto are not on that list. For 2027 the old system applies: exempt amount €60.280, deemed return 6,38% on crypto and investments and 1,27% on bank money, tax rate 36%. It uses your balances on 1 January and counts only the full months you live here. If your real return is lower, you can ask to be taxed on that instead.'},
  {k:'th',t:'Thailand: four checks before you lean on it',lede:'Visa-free is now 30 days, the long-stay visa must be arranged from home, banks are picky, and the tax relief is still not law.',
    d:'(1) Since 15 Sep 2026 visa-free entry is 30 days, for tourism. (2) The five-year DTV can reportedly only be requested in your own country since 31 Aug 2026; confirm with the embassy in The Hague. (3) Many branches refuse an account to a DTV holder. Only the onshore crypto route needs one. (4) The plan to exempt foreign income brought in within a year was still a draft on 6 Dec 2026. Until it is published: foreign income you bring in while tax resident is taxed, and what never enters Thailand is not. Coaching done while you sit in Thailand counts as Thai income either way.'},
  {k:'fatf',t:'Philippines: money-laundering review in 2027',lede:'It left the grey list in 2025 and is reviewed again in 2027. A return would slow bank transfers, not change your tax.',
    d:'Check the status before you put a Philippine address on your accounts. A new listing would mean more questions on transfers from Kraken to ING. You use no Philippine bank, so it stops there.'},
  {k:'r29',due:'2030-01-01',t:'iBonds 2029 pays out at par',lede:'Your mix turns {s:ib29} into cash without a sale. Decide then: reinvest it, or keep it for a house.',
    d:'Every mix holds this rung. Options then: money market, a later iBonds rung, or the house budget.'},
  {k:'r31',due:'2032-01-01',t:'iBonds 2031 pays out at par',lede:'The last rung. Decide to stay or return before this date.',d:'It lands right at the default plan end, December 2031.'}
];

/* Path. when = short timing tag. why opens on tap. settled steps carry no checkbox; ids never change, so saved checkmarks survive. */
const PATH=[
  {id:'prep',name:'Prepare',when:'now → summer 2027',steps:[
    {id:'n27h',t:'Choose your selling moment: before the scaffolding, or after the works',when:'by mid-February',why:'Before: the listing must be online around the start of March, because the scaffolding is planned from early May and viewings have to be done by then. You leave around June. After: list once the frames on your floor are in and the sheets are off, around September, and leave around December. Waiting should bring a better price, new frames in the photos and a new energy label. It costs about half a year. If the flat is not ready for photos by mid-February, the choice has made itself. The works schedule is a draft, so check it again before you decide.'},
    {id:'n27a',t:'Save your balances as they stood on 1 January 2027',when:'this week',why:'Your last Dutch box 3 year is valued on this date. Download statements from Kraken, IBKR, DEGIRO and ING now, while the date is easy to pick, and add a price screenshot for anything that is not in euros.'},
    {id:'n27b',t:'Bring the source-of-funds file up to date and renew its backup',when:'this week',why:'Add every purchase made since the last backup: the exchange confirmation with date, amount and price, and a line in the cover letter. New evidence is the one reason to renew the backup.'},
    {id:'n27c',t:'File the 2026 income tax return',when:'1 Mar – 30 Apr',why:'In before 1 May normally means no interest. Nothing was paid in advance for 2026, so set the money aside. In box 3, ask to be taxed on your actual return if that was lower than the deemed one: a losing year then costs nothing there.'},
    {id:'n27i',t:'Claim back box 3 for 2022 and 2025',when:'2022: before 31 Dec 2027',why:'For years in which your real return was lower than the deemed one. 2022 goes through the form Opgaaf werkelijk rendement and expires at the end of 2027. 2025 goes by amending the return. Easier from a Dutch address, so do both before you leave.'},
    {id:'p2',t:'Choose a backup bank, or decide you do without',when:'before you leave',why:'The one thing you cannot do later: a second European account is easy to open while you live here and close to impossible from the Philippines. Options: ABN AMRO, Millennium bcp, or none. ING stays the main bank, but it can end the relationship without a reason. Ask one plain question: can I keep the account with a Philippine address? Give no amounts and no plans. What an account pays for matters: receiving money is harmless, paying Dutch utilities or municipal taxes looks like a home here.'},
    {id:'n27d',t:'Decide whether you want the Thai DTV visa',when:'before you leave',why:'Five years, 180 days per entry, 10,000 baht, showing 500,000 baht in savings, often for about three months beforehand. Since 31 August 2026 you can reportedly apply only in your own country, with a police certificate. That comes from one secondary source, so ask the Thai embassy in The Hague. Without it Thailand is 30 days at a time.'},
    {id:'p9',t:'Book one session with a Dutch cross-border tax adviser',when:'once the itinerary is real',why:'One question is worth paying for: on your actual itinerary, will the tax office accept that you no longer live in the Netherlands (art. 4 AWR), and does a few months in the Philippines count as having lived there (art. 2.2 Wet IB)? Skip a treaty analysis: the Dutch–Philippine treaty does not protect the sale. The dated record that you asked is worth something too.'},
    {id:'p10',t:'Visit an ING Servicepunt: signature and ID on file',when:'before you deregister',why:'Cannot be done from abroad, and without it ING cannot act on written instructions. Same visit: check that your card does not expire while you are away, because a new one is posted to your registered address, and ask which package you can keep abroad and whether the card insurance still works. A second card from another company is good insurance.'},
    {id:'p3',t:'Check that Kraken has nothing pending',when:'before you leave',why:'Identity questions are easiest while you live here. Keep the Dutch address until you leave, because it is true. Never leave a request from Kraken unanswered: after two reminders it must block selling.'},
    {id:'p6',t:'Get a fresh health insurance quote',when:'about 2 months ahead',why:'IMG Global was your pick at about €120 a month, quoted in mid-2026. If it bills in dollars it now costs more: the dollar is up 9% since August. Dutch cover ends when you deregister.'}]},
  {id:'exit',name:'Exit',when:'2027 · around June or December',steps:[
    {id:'n27e',t:'Ask an estate agent for two prices: now, and after the works',when:'January',why:'The gap between those two prices is what waiting earns you, so it is the number the choice turns on. Ask it about your flat as it is today, and about the same flat with new frames, district heating and a new label. Then agree the listing week. Selling while the scaffolding stands is the weak option: covered windows cost you bidders and you give away the label.'},
    {id:'x1',t:'Sell the flat',when:'spring, or after the works',why:'Also your best tax argument: no home available in the Netherlands is the strongest sign that you left. Treat it as sold when the contract is signed and the buyer’s conditions have expired. Best order: transfer, money into the mix, then deregister. Selling before the scaffolding, the transfer itself may fall while it stands; only the viewings must be done. Selling after the works, watch 1 January 2028: see the agenda. Leaving before the transfer with a power of attorney at the notary is a fallback: you would still own a Dutch home when you leave, and the money would arrive after you have gone.'},
    {id:'n27f',t:'Close down or hand over the business',when:'before you leave',why:'Leaving a Dutch business running can keep you taxable here. End the KvK registration, file the last VAT return, and settle the profit on closing in your 2027 tax return. The extra deduction for closing was set to shrink a lot in 2027; check the amount before you count on it.'},
    {id:'x6',t:'Empty and close DEGIRO, and update Computershare',when:'before you deregister',why:'DEGIRO does not keep clients in the countries you are going to. Transfer to IBKR or sell while you still live here. Shares registered in your own name at Computershare stay yours abroad, but letters and tax forms go to the address on file: change it when your new one is real.'},
    {id:'x2',t:'Put the pot into your chosen mix at IBKR',when:'after the sale, before you deregister',why:'Full product access needs a residence. Update the principal dial first, and refresh the yields that week.'},
    {id:'x3',t:'Check that the payout dates still fit',when:'when you buy',why:'The rungs pay out around 1 January 2030, 2031 and 2032. If your plan end moves, move the rungs with it.'},
    {id:'x4',t:'Set up access to your coins for someone you trust',when:'before you leave',why:'See the playbook on access if something happens to you.'},
    {id:'x5',t:'Deregister, and keep proof of everything',when:'from 5 days before departure',why:'Four things make the exit clean: deregistered at the municipality, no home available to you, Dutch health insurance ended, and daily life gone from here. You can deregister from five days before you leave; ask for written proof. Keeping ING open is fine as long as it only receives money and the card stays unused in the Netherlands: card payments are how an inspector rebuilds where you were. The 12-month boomerang clock starts when you actually leave.'},
    {id:'n27g',t:'File the 2027 return as an emigrant (M form)',when:'2028',why:'For the year you leave you file the M return, online with DigiD or on paper. For 2025 it opened on 1 May of the next year. Make sure DigiD works abroad before you go.'}]},
  {id:'nomad',name:'Nomad',when:'after departure · resident nowhere',steps:[
    {id:'n2',t:'Start in the Philippines, rent a real place, then change the Kraken address once',when:'first stop',why:'Two reasons. Kraken wants proof of address before it changes your country. And having really lived somewhere else is what breaks the boomerang rule. Two papers are enough: a written rental agreement and one document a bank accepts as proof of address. Kraken needs a valid declaration within 90 days of a change. Keep the papers for twelve years after the year you sell. Never use an address you did not live at.'},
    {id:'n1',t:'Stay resident nowhere: count days, keep no home, keep no anchor',when:'always',why:'Days alone are not the test. Vietnam, Japan, Cambodia and Indonesia can also claim you over a lease or a settled home. Stay under 182 days a tax year in India, less if you come every year, and under 180 in any country that taxes worldwide income. The Philippines is safe to exceed. Thailand only if sale proceeds never enter the country.'},
    {id:'n3',t:'Check the living costs on the ground',when:'first stays',why:'They were costed from a desk, then converted at today’s exchange rate. Real rents will correct them.'},
    {id:'n5',t:'Staying past 59 days in the Philippines: get the ACR I-Card and file the yearly report',when:'yearly, 1 Jan – 1 Mar',why:'Immigration paperwork, not tax. The first card needs fingerprints in person; after that there is a short report at the immigration office each year.'},
    {id:'a2',t:'Change your country of residence at IBKR and ING',when:'when it is true',why:'Declared residence must be true and current everywhere. Change it calmly, with proof of address, never in the middle of a sale.'}]},
  {id:'offramp',name:'Off-ramp',when:'whenever you decide to sell',steps:[
    {id:'oq',t:'Run the pre-sale check',when:'before any sale',why:'(1) Declared residence true, and changed months ago, not today. (2) Kraken account open with nothing pending. (3) Coins on the exchange. (4) Source-of-funds file at hand. (5) Money goes to ING, never to a bank in a country that taxes what you bring in. (6) ING told by one short email weeks ahead. (7) No country that taxes worldwide income can claim you as resident this year; in Thailand, no sale money enters. (8) More than 12 months since you left, or sure you will not move back, or able to show where you lived.'},
    {id:'o0',t:'If it is easy, be in Singapore, Hong Kong or Dubai when you click',when:'a preference',why:'This guards against one open question: whether the Philippines could treat a sale clicked on its soil as Philippine income. If the Philippines did treat it as local income, the rate could be 25% of the full sale amount after a short stay, or up to 35% of the gain as a resident. It does nothing for Dutch tax and must never cost you the price.'},
    {id:'o1',t:'Sell on Kraken and send the euros to ING',when:'same week',why:'Kraken’s published limits are $100,000 a day and $500,000 in 30 days, so a large amount goes out over several days. Write down why as you go. Living in Thailand: never bring the proceeds in. Czechia only works for coins you held untouched for three years.'},
    {id:'o2',t:'File where a duty exists',when:'the year after',why:'Philippines: nothing to file on foreign gains of a foreigner. Thailand: nothing for money that never entered; keep the proof. A sale on a licensed Thai exchange does need records and a return.'},
    {id:'o3',t:'Put the proceeds into the mix',when:'after the sale',why:'Raise the principal dial and the crypto sleeve becomes income.'}]},
  {id:'fork',name:'Fork',when:'around the end of the plan',steps:[
    {id:'f1',t:'Decide: stay, or return to the Netherlands',why:''},
    {id:'f2',t:'If you return: buy outside the expensive areas',why:'The floor under the pot is what makes this possible in any scenario.'}]}
];
/* Steps with nothing left to do. Shown in one collapsed list so the reasoning is not reinvented. */
const SETTLED=[
  ['p1','IBKR account','Open for years and it survives the move.'],
  ['p2b','Test transfer Kraken → ING','The route works for ordinary amounts. A large one can still raise questions, which is what the source-of-funds file is for.'],
  ['p5','Invest the cash on Kraken','Nothing left to do here; the paperwork is a step in Prepare.'],
  ['p8','Source-of-funds file','Complete and backed up. Renew the backup only when new evidence is added.'],
  ['p7','Term deposits','Not used: iBonds pay more, can be sold, and do not depend on where you live.'],
  ['p4','Refreshing yields','Covered by the ECB row in the agenda.'],
  ['n4','Watching the moving parts','Covered by the agenda.'],
  ['a1','Tax-residency certificate','Not needed anywhere. It would not protect the sale: the Dutch–Philippine treaty lets the Netherlands tax gains for six years after you leave. What protects you is that Dutch law does not tax a non-resident’s crypto.'],
  ['f3','Voluntary AOW insurance','You decided against it. Each year abroad costs 2% of the state pension, and that is accepted.'],
  ['a3','Thai bank plus Bitkub','Only for the onshore Thai route, which is not the plan.'],
  ['a4','Czech three-year route','Each trade restarts the clock, so too few coins would qualify.'],
  ['a5','Georgia’s 1% regime','Only relevant if Georgia becomes your base. It now needs a work permit too.'],
  ['crd','EU rule on non-EU banks, 11 January 2027','Binds banks outside the EEA. ING is inside it, so nothing changes for you.']
];

const PLAYBOOKS=[
  {id:'pump',icon:'▲',accent:'ok',title:'Sudden pump: you want to sell within two weeks',sub:'what to do, by where you are in the plan',body:[
    {h:'Still living in the Netherlands',p:'Sell as a resident. Until the new box 3 starts (planned 1 January 2029) there is no separate tax on the gain; box 3 taxes a deemed return on your 1 January balance.'},
    {h:'Left less than 12 months ago',p:'Read the boomerang playbook first. Moving back within a year without having lived elsewhere makes you a Dutch resident for the whole time away. Before the new box 3 starts that means the deemed-return tax; after it starts, tax on the actual return.'},
    {h:'Travelling, resident nowhere',p:'Run the pre-sale check in Path, sell on Kraken, send the euros to ING. The Philippines does not tax a foreigner’s foreign gains at any residency status. If a stop in Singapore, Hong Kong or Dubai is easy, click there.'},
    {h:'Living in Thailand',p:'Same sale, but the proceeds never enter Thailand: no transfer, no cash machine, no card.'},
    {h:'Do not',p:'Change your declared country in the middle of it, use an exchange you do not know, or leave a question from Kraken open.'}]},
  {id:'tree',icon:'⑂',accent:'ok',title:'Who can tax the sale?',sub:'a gain is taxed only if a country has a claim at that moment',body:[
    {h:'1 · Have you cleanly left the Netherlands?',p:'No, and the new box 3 has not started: you can sell, box 3 stays a deemed return. No, and it has started: leave first. Yes: Dutch law has no claim on a non-resident’s crypto. Keep the exit papers, and mind the first 12 months.'},
    {h:'2 · Are you tax resident somewhere this year?',p:'Nowhere, or in the Philippines: 0% on a sale on a foreign exchange. Thailand: 0% as long as the money never enters; cleanest in a year with fewer than 180 Thai days. Cambodia, India, or any country taxing worldwide income: do not sell in that year.'},
    {h:'3 · The one open question',p:'If you click while in the Philippines, its tax office could argue the gain is local. Clicking from Singapore, Hong Kong or Dubai removes the argument. Useful, never required.'},
    {h:'The treaty is not your protection',p:'It lets the Netherlands tax gains for six years after you leave. Nothing in Dutch law uses that room today for a non-resident’s crypto. A new law could, which is why the agenda keeps watching.'}]},
  {id:'boom',icon:'⟲',accent:'bad',title:'The 12-month boomerang (art. 2.2 Wet IB)',sub:'moving back within a year can undo the exit',body:[
    {h:'The rule',p:'If you stop living in the Netherlands and live here again within a year, without having lived in another country in between, you count as a resident for the whole time away. Before the new box 3 starts that costs the deemed-return tax; after it starts, tax on the actual return.'},
    {h:'What breaks it',p:'Having really lived somewhere else. The law does not ask for tax residence there. Being taxed as a resident in an EU or listed treaty country is a second way out, but only if that country taxes largely the same things as the Netherlands, so do not count on it in Asia. Touring from hotel to hotel may not count as living anywhere, so a few months in one rented place early on is worth having.'},
    {h:'What to do',p:'Avoid selling in the first 12 months unless you are sure you will not move back, or can show where you lived. After 12 months the rule is gone.'},
    {h:'Forced home early?',p:'Selling just before you register again does not help: the rule covers the whole time away. Stay abroad until the year is over if you can, or be able to show where you lived.'}]},
  {id:'crash',icon:'▼',accent:'warn',title:'Crash: use the cash, hold the rest',sub:'how much cash you have depends on the mix you hold',body:[
    {h:'What holds',p:'Money market: no dip. Short govt and German bonds: usually up in a stock crash, but down when interest rates jump, as in 2022. iBonds: dip, then recover by their end date, so do not sell them in a panic.'},
    {h:'Cash you can use',p:'Money market plus govt: Never red {cash:safety} · Cash + ladder {cash:target3} · Ladder {cash:allig} · Long ladder {cash:deploy}. Sellable any weekday, cash in 2–4 business days.'},
    {h:'Second line: borrow, do not sell',p:'IBKR lends against iBonds. Keep the loan under 40% of them: {loan:safety} · {loan:target3} · {loan:allig} · {loan:deploy} for the same four mixes. Only after the cash is used, never in the month you change your country at IBKR, and check their rate and limits first: the broker can change them at the worst moment.'},
    {h:'Dutch house prices fall too, and you want to buy early',p:'iBonds can be sold the same day. Expect to lose about 4–6% in a panic, less every year. A house 15–30% cheaper more than covers that.'}]},
  {id:'eurexit',icon:'◎',accent:'warn',title:'The euro itself is in trouble',sub:'the one risk euro bonds cannot cover',body:[
    {h:'The gap',p:'Everything in the mix is in euros, and you will spend in Asian currencies. Between August and the end of 2026 the euro lost 3–10% against most of them. That is ordinary movement and Match already counts it. This card is about a break-up, capital controls or a collapse.'},
    {h:'Triggers',p:'(1) Spreads explode and a large member’s government talks about leaving. (2) Capital controls anywhere in the euro area. (3) Inflation stays far above your assumption and the ECB does not respond. It expects 3.1% for 2027 and raised rates twice since September, so this is worth watching but has not fired. (4) You decide to stay in Asia for good.'},
    {h:'Response',p:'Move 10–15% of the core into physical gold funds and short Swiss or US government paper, all at IBKR, in calm markets. Doing it now would cost some income every month for a risk that has not shown up.'}]},
  {id:'return',icon:'↩',accent:'warn',title:'Forced early return',sub:'illness, family, or you have had enough',body:[
    {h:'Within 12 months of leaving',p:'Read the boomerang playbook before you register again.'},
    {h:'Coins still unsold',p:'More than 12 months after you left: if you can choose, sell and move the money first, register second. Within 12 months that order does not help, because the boomerang rule reaches back over the whole time away, unless you really lived in another country in between.'},
    {h:'The pot',p:'The floor is there for this: the principal is intact, so buying a home stays possible whenever you come back. IBKR and ING carry on.'}]},
  {id:'thhome',icon:'⌂',accent:'ok',title:'Living in Thailand',sub:'possible without giving up the 0% on a sale',body:[
    {h:'What it costs',p:'From 180 days a year you are tax resident and pay on the foreign income you bring in. For living money at your budget that was worked out at roughly 3.5%, plus a yearly return each March.'},
    {h:'Two rules for the crypto money',p:'Never bring the proceeds in, by transfer, cash machine or card, not even years later. And keep the year of the sale under 180 Thai days: then Thailand has no claim at all.'},
    {h:'Get in first',p:'Visa-free is 30 days. Living there takes the DTV or another long-stay visa, and that now seems to start from the Netherlands.'},
    {h:'Check again before you settle',p:'The draft tax relief, an old plan to tax worldwide income, and whether Kraken still opens from inside Thailand.'}]},
  {id:'stay',icon:'⚓',accent:'ok',title:'You meet someone, or you stay for good',sub:'the plan’s frame no longer fits',body:[
    {h:'',p:'Then local tax planning takes over, and coaching income matters more than the pot. Start with the coaching line on that country’s card. Consider moving part of the floor out of euros.'}]},
  {id:'nlmotion',icon:'◉',accent:'warn',title:'A Dutch exit tax arrives',sub:'two different ideas, neither has a text yet',body:[
    {h:'Where it stands',p:'(1) An exit levy for very wealthy people: asked for by parliament in November 2026, to be worked out with the 2028 tax plan. (2) A rule that keeps emigrants taxable for years after leaving: studied, found to raise little, no bill. Separate from both, the new box 3 treats leaving as a sale of securities, but only once it has started.'},
    {h:'How fast it could go',p:'A tax plan published on Prinsjesdag can be law on 1 January, and a measure against avoidance can count from the day it is announced. A rule that follows emigrants abroad would more likely take years.'},
    {h:'If a text appears',p:'Read three things: who it covers, from what date, and whether people who already left are spared. If you are still here, consider leaving before it starts.'}]},
  {id:'addr',icon:'✉',accent:'ok',title:'What your address at the exchange does',sub:'it decides who gets told, not who may tax',body:[
    {h:'What it does',p:'Kraken reports the gross amount you received from sales to the Irish tax office, which passes it on to the country you declared as tax residence. No purchase price, no explanation attached.'},
    {h:'The rule',p:'Dutch until you leave, because it is true. Then change it once, with proof of address, to a place you really live in and return to. After a change you have 90 days to confirm; later than that, both countries can get the report.'},
    {h:'Why not leave it Dutch',p:'A large sale reported to the Netherlands in a year you file nothing there is what starts an investigation. And after the flat is sold you can no longer prove a Dutch address.'}]},
  {id:'freeze',icon:'◈',accent:'warn',title:'A bank or Kraken holds your money',sub:'a question, not a loss',body:[
    {h:'First',p:'Answer, do not argue, and do not move money around it. Your source-of-funds file is the answer: send the strongest documents first, in the order the cover letter gives.'},
    {h:'Prevent it',p:'One short email to ING weeks ahead. Sell only on Kraken. Send large amounts over several days because of Kraken’s limits, and note the reason as you go.'}]},
  {id:'estate',icon:'▣',accent:'bad',title:'Something happens to you abroad',sub:'someone must be able to reach the coins and the accounts',body:[
    {h:'',p:'Written instructions, and the recovery phrase split so that no single loss or person is fatal, for example a steel backup with someone you trust. Note who may instruct IBKR and ING, and name beneficiaries where that exists. Do this before you leave.'}]}
];
