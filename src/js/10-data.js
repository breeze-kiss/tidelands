/* TIDELANDS · data tables: terrain, units, techs, tribes */
(function () {
  const TL = (window.TL = window.TL || {});

  /* iso tile metrics (world px, before camera zoom) */
  TL.TW = 78;
  TL.TH = 39;
  TL.ELEV = { deep: 0, flat: 2, plain: 9, forest: 10, mountain: 24 };

  TL.TERRAIN = {
    deep: { label: 'Open sea' },
    flat: { label: 'Tide flat' },
    plain: { label: 'Grassland' },
    forest: { label: 'Forest' },
    mountain: { label: 'Ridge' }
  };

  /* attack/defence are relative; damage = 4.5 * atk^2 / (atk + def) */
  TL.UNITS = {
    warrior: {
      name: 'Warrior', cost: 2, atk: 3, def: 3, hp: 10, move: 2, range: 1, tech: null,
      blurb: 'Cheap, balanced, always available.'
    },
    archer: {
      name: 'Archer', cost: 3, atk: 2, def: 2, hp: 10, move: 2, range: 2, tech: 'archery',
      blurb: 'Strikes from two tiles. Melee cannot answer.'
    },
    defender: {
      name: 'Defender', cost: 3, atk: 1.5, def: 4, hp: 15, move: 2, range: 1, tech: 'fortify',
      blurb: 'A wall with a spear. Holds cities.'
    },
    rider: {
      name: 'Rider', cost: 5, atk: 3.5, def: 1, hp: 10, move: 3, range: 1, tech: 'riding',
      blurb: 'Three tiles a turn. Raids and escapes.'
    },
    catapult: {
      name: 'Catapult', cost: 8, atk: 3.5, def: 1, hp: 10, move: 2, range: 3, tech: 'siege',
      blurb: 'Range 3. Cannot move and fire in one turn.'
    }
  };
  TL.UNIT_ORDER = ['warrior', 'archer', 'defender', 'rider', 'catapult'];

  TL.TECHS = {
    archery: { name: 'Archery', cost: 5, requires: null, icon: 'bow', blurb: 'Unlock Archers.' },
    fortify: { name: 'Fortify', cost: 5, requires: null, icon: 'shield', blurb: 'Unlock Defenders.' },
    riding: { name: 'Riding', cost: 7, requires: null, icon: 'hoof', blurb: 'Unlock Riders.' },
    trade: { name: 'Trade', cost: 7, requires: null, icon: 'coin', blurb: '+1 star from every city.' },
    siege: { name: 'Siegecraft', cost: 11, requires: 'archery', icon: 'gear', blurb: 'Unlock Catapults.' }
  };
  TL.TECH_ORDER = ['archery', 'fortify', 'riding', 'trade', 'siege'];

  TL.TRIBES = [
    { name: 'Tideborn', color: '#45d9cd', dark: '#0e6f76', ink: '#02282c', home: 'Pearl Harbour' },
    { name: 'Coral Kin', color: '#ff7d5c', dark: '#8e2f1d', ink: '#2a0b05', home: 'Ember Cay' },
    { name: 'Dune Wardens', color: '#f2c14e', dark: '#7d5c11', ink: '#2a2005', home: 'Sunken Gate' },
    { name: 'Mist Walkers', color: '#b7a4f5', dark: '#4b3596', ink: '#1b1138', home: 'Pale Reach' }
  ];

  TL.CONFIG = {
    W: 25,
    H: 25,
    factions: 4,
    tidePeriod: 3,
    maxTurns: 30,
    startStars: 5,
    visionUnit: 5,
    visionCity: 6,
    cityIncome: 2
  };

  TL.SYLLABLES = ['Ael', 'Bry', 'Cal', 'Dun', 'Esk', 'Fen', 'Gal', 'Hal', 'Ith', 'Jor',
    'Kel', 'Lyr', 'Mor', 'Nym', 'Orn', 'Pyr', 'Quel', 'Rho', 'Syl', 'Tor', 'Uln', 'Vey', 'Wyn', 'Xan', 'Yr', 'Zel'];
  TL.CITY_SUFFIX = ['hold', 'mouth', 'rest', 'watch', 'mere', 'cove', 'spire', 'gate', 'haven', 'reach'];

  TL.cityName = function (rng) {
    const ai = Math.floor(rng() * TL.SYLLABLES.length);
    let bi = Math.floor(rng() * TL.SYLLABLES.length);
    if (bi === ai) bi = (bi + 5) % TL.SYLLABLES.length;
    const a = TL.SYLLABLES[ai];
    const b = TL.SYLLABLES[bi].toLowerCase();
    const c = TL.CITY_SUFFIX[Math.floor(rng() * TL.CITY_SUFFIX.length)];
    return a + b + c;
  };
})();
