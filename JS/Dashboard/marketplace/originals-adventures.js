/** FOD Originals: official adventures, encounters, maps and handouts. Plain data, no UI. */
(function (global) {
  'use strict';
  var list = global.FogOriginals = global.FogOriginals || [];

  // ---------------------------------------------------------------------------
  // 1. Adventure: The Last Light of Harrowmere (one-shot, levels 3–4)
  // ---------------------------------------------------------------------------

  // Homebrew shared by the adventure and the maps (stat blocks follow JS/Dashboard/homebrew/homebrew-model.js).
  var MISTLING = {
    kind: 'monster',
    name: 'Mistling',
    summary: 'A small, malicious knot of living fog that drifts through cracks and steals the warmth from anyone it touches.',
    data: {
      description: 'Mistlings are scraps of a dead dragon’s hatred, given shape by magical fog. They have no faces, only a cold pressure and a smell of brine. They gather in the dark around anything warm, and they follow the strongest will nearby, which is usually whoever woke the fog.\n\nA mistling that leaves its fog bank for more than an hour thins away to nothing. Bright light from the Ember Lantern drives them back.',
      size: 'Small', type: 'Elemental', typeTags: '', alignment: 'Neutral Evil',
      ac: 13, acNote: '', hitDice: 4, hpOverride: null, speed: '10 ft., Fly 30 ft. (hover)',
      abilities: { str: 6, dex: 16, con: 12, int: 6, wis: 12, cha: 8 },
      saves: [], skills: { stealth: 1 }, initiativeProf: 0,
      vulnerabilities: '', resistances: 'Cold', immunities: 'Poison; Exhaustion, Grappled, Poisoned, Prone, Restrained', gear: '',
      senses: 'Darkvision 60 ft.', languages: 'Understands Common and Draconic but can’t speak',
      cr: '1/2', legendaryUses: 3,
      traits: [
        { name: 'Fog Form', mode: 'text', text: 'The mistling can move through a space as narrow as 1 inch without expending extra movement, and it can enter and end its turn in another creature’s space. It has Advantage on Dexterity (Stealth) checks made in fog or mist.' },
      ],
      actions: [
        { name: 'Chilling Touch', mode: 'attack', attackType: 'melee', ability: 'dex', reach: 5, dice: 1, die: 8, damageType: 'Cold', text: 'The target can’t take Reactions until the start of its next turn.' },
      ],
      bonusActions: [
        { name: 'Melt into Mist', mode: 'text', text: 'The mistling takes the Hide action. It can do so only while it is in fog, mist or Dim Light.' },
      ],
      reactions: [], legendaryActions: [],
    },
  };

  var FOG_DROWNED = {
    kind: 'monster',
    name: 'Fog-Drowned',
    summary: 'A corpse claimed by the mere, walked back to shore by magical fog to drag the living down with it.',
    data: {
      description: 'When a dragon’s fog lies on deep water, the drowned do not rest. A fog-drowned is a waterlogged body in the clothes it died in, moving with the slow patience of something that no longer needs to breathe. It remembers nothing of who it was, but it walks toward the places it knew.\n\nThe fog-drowned return to the mud when the magic of the fog ends.',
      size: 'Medium', type: 'Undead', typeTags: '', alignment: 'Neutral Evil',
      ac: 11, acNote: '', hitDice: 6, hpOverride: null, speed: '25 ft., Swim 30 ft.',
      abilities: { str: 15, dex: 8, con: 16, int: 3, wis: 8, cha: 5 },
      saves: ['wis'], skills: {}, initiativeProf: 0,
      vulnerabilities: '', resistances: '', immunities: 'Poison; Exhaustion, Poisoned', gear: '',
      senses: 'Darkvision 60 ft.', languages: 'Understands Common but can’t speak',
      cr: '1', legendaryUses: 3,
      traits: [
        { name: 'Drowned Lungs', mode: 'text', text: 'When the fog-drowned dies, it exhales a burst of freezing, brackish fog. _Constitution Saving Throw:_ DC 13, each creature within 5 feet of it. _Failure:_ 5 (2d4) Cold damage, and the target has the Poisoned condition until the end of its next turn. _Success:_ Half damage only.' },
      ],
      actions: [
        { name: 'Multiattack', mode: 'text', text: 'The fog-drowned makes two Slam attacks. If both hit the same Medium or smaller creature, that creature has the Grappled condition (escape DC 12).' },
        { name: 'Slam', mode: 'attack', attackType: 'melee', ability: 'str', reach: 5, dice: 1, die: 8, damageType: 'Bludgeoning' },
      ],
      bonusActions: [], reactions: [], legendaryActions: [],
    },
  };

  var BREATH = {
    kind: 'monster',
    name: 'Breath of Vaelthrys',
    summary: 'The last breath of a slain fog dragon, a vast shape of freezing mist that rises from her buried heart-ember.',
    data: {
      description: 'Two centuries ago the pale dragon Vaelthrys died over the mere, and her final breath never left it. The Breath of Vaelthrys is that exhalation given will: a long, coiling shape of mist with the suggestion of a horned head and burning cold eyes. It speaks in the voices of the drowned.\n\nThe Breath is bound to the Fogheart, the dragon’s crystallized heart-ember. It can be beaten back but not slain while the Fogheart is fed; it can be put back to sleep with the Ember Lantern burning gold, or sent home forever by speaking the dragon’s true name over the Fogheart (see The Last Light of Harrowmere).',
      size: 'Large', type: 'Undead', typeTags: '', alignment: 'Chaotic Evil',
      ac: 13, acNote: '', hitDice: 10, hpOverride: null, speed: '0 ft., Fly 40 ft. (hover)',
      abilities: { str: 14, dex: 16, con: 16, int: 12, wis: 14, cha: 16 },
      saves: ['dex', 'wis'], skills: { perception: 1 }, initiativeProf: 1,
      vulnerabilities: '', resistances: 'Cold, Necrotic; Bludgeoning, Piercing, Slashing (see Fog Body)', immunities: 'Poison; Exhaustion, Grappled, Paralyzed, Petrified, Poisoned, Prone, Restrained', gear: '',
      senses: 'Blindsight 60 ft.', languages: 'Common, Draconic',
      cr: '4', legendaryUses: 3,
      traits: [
        { name: 'Fog Body', mode: 'text', text: 'The breath can move through a space as narrow as 1 inch and through other creatures’ spaces. It has Resistance to Bludgeoning, Piercing and Slashing damage unless it is within the Bright Light of an Ember Lantern whose flame burns gold.' },
        { name: 'Freezing Mist', mode: 'text', text: 'At the start of each of the breath’s turns, each creature of its choice within 10 feet of it takes 3 (1d6) Cold damage.' },
        { name: 'Bound to the Fogheart', mode: 'text', text: 'The breath can’t move more than 60 feet from the Fogheart. If it drops to 0 Hit Points while the Fogheart is still being fed (the Ember Lantern burns blue), it reforms in the Fogheart’s space at the start of the next round with half its Hit Point maximum. If the lantern burns gold when it drops to 0 Hit Points, it is drawn into the Fogheart and sleeps.' },
      ],
      actions: [
        { name: 'Multiattack', mode: 'text', text: 'The breath makes two Frost Claw attacks.' },
        { name: 'Frost Claw', mode: 'attack', attackType: 'melee', ability: 'dex', reach: 10, dice: 1, die: 8, damageType: 'Cold', text: 'If the target is a creature, its Speed is reduced by 10 feet until the start of the breath’s next turn.' },
        { name: 'Grave-Fog Breath (Recharge 5–6)', mode: 'save', save: 'con', dcAbility: 'con', targets: 'each creature in a 15-foot Cone', dice: 4, die: 8, damageType: 'Cold', failure: 'The target also has the Blinded condition until the end of its next turn.', success: 'Half damage only.' },
      ],
      bonusActions: [
        { name: 'Voice of the Drowned', mode: 'save', save: 'wis', dcAbility: 'cha', targets: 'one creature the breath can see within 30 feet that can hear it', dice: 0, die: 6, damageType: 'Psychic', failure: 'The target has the Frightened condition until the end of its next turn. The breath speaks to it in the voice of someone it has lost.', success: '' },
      ],
      reactions: [], legendaryActions: [],
    },
  };

  var ILSABET = {
    kind: 'npc',
    name: 'Ilsabet Morrow',
    summary: 'The Wyrmlight keeper’s grieving apprentice, who put out the beacon to bring her drowned twin home through the fog.',
    data: {
      description: 'Ilsabet Morrow is nineteen, clever and exhausted. Her twin brother Tam drowned in the mere last winter and his body was never found. This autumn she heard his voice in the fog, and in the founders’ old book she found the page that tells how the Ember Lantern’s flame can be turned. She believes the fog keeps the drowned safe and that waking “the Pale Mother” will give Tam back. She is wrong, and part of her already knows it.',
      size: 'Medium', type: 'Humanoid', typeTags: 'Human', alignment: 'Chaotic Neutral',
      ac: 13, acNote: 'leather armor', hitDice: 6, hpOverride: null, speed: '30 ft.',
      abilities: { str: 9, dex: 14, con: 12, int: 13, wis: 15, cha: 16 },
      saves: ['wis', 'cha'], skills: { deception: 1, insight: 1, religion: 1 }, initiativeProf: 0,
      vulnerabilities: '', resistances: '', immunities: '', gear: 'Leather Armor, the torn page from the founders’ book',
      senses: '', languages: 'Common, Draconic',
      cr: '2', legendaryUses: 3,
      traits: [
        { name: 'Fog-Touched', mode: 'text', text: 'Ilsabet sees normally through fog and mist, including magical fog.' },
      ],
      actions: [
        { name: 'Multiattack', mode: 'text', text: 'Ilsabet makes two Fog Lash attacks. She can replace one attack with a use of Spellcasting.' },
        { name: 'Fog Lash', mode: 'attack', attackType: 'both', ability: 'cha', reach: 10, range: '60', dice: 1, die: 10, damageType: 'Cold' },
        { name: 'Spellcasting', mode: 'text', text: 'Ilsabet casts one of the following spells, requiring no Material components and using Charisma as the spellcasting ability (spell save DC 13):\n**At Will:** _Thaumaturgy_\n**1/Day Each:** _Fog Cloud_, _Hold Person_' },
      ],
      bonusActions: [
        { name: 'Fog Step (2/Day)', mode: 'text', text: 'Ilsabet casts _Misty Step_, using the same spellcasting ability as Spellcasting.' },
      ],
      reactions: [], legendaryActions: [],
      role: 'Apprentice keeper of the Wyrmlight',
      appearance: 'Thin, pale, nineteen; frost in her dark braid, a fisher’s wool coat two sizes too big (it was Tam’s).',
      personality: 'Quick, stubborn and very tired. She argues from scripture and from the founders’ book, and she is hard to out-quote. Under the certainty is a girl who has not slept properly since winter and who flinches whenever the fog speaks with Tam’s voice and gets a detail wrong.',
      motivation: 'Bring her drowned twin brother Tam home. She believes the dragon’s fog keeps the drowned and can return them.',
      voice: 'Low and fast, finishes other people’s sentences; says “Brother Aldous taught me that” whenever she is cornered.',
      secrets: 'She drugged Brother Aldous with nightroot tea, took the Ember Lantern from the beacon and turned its flame blue to feed the Fogheart. She keeps Aldous alive in the Drowned Cells because she cannot bring herself to hurt him. Shown Tam’s reed-boat pendant (taken from his fog-drowned body in the tower yard) or otherwise convinced that the fog only wears the faces of the dead, she breaks and can help bind or release the Breath.',
      hasStats: true,
    },
  };

  var ODILE = {
    kind: 'npc',
    name: 'Reeve Odile Varn',
    summary: 'The hard-headed reeve of Harrowmere, who wants the fog gone and the village safe, and is not above a little profit on the side.',
    data: {
      description: 'Odile Varn has been reeve of Harrowmere for eleven years. She keeps the dikes, the tithe rolls and the peace, and she has quietly been writing to a lowland merchant about draining part of the fen once the old ways “stop being necessary”. That makes her look guilty. She is not: she needs the Wyrmlight lit as badly as anyone, because she has two children in the village.',
      size: 'Medium', type: 'Humanoid', typeTags: 'Human', alignment: 'Lawful Neutral',
      ac: 12, acNote: '', hitDice: 2, hpOverride: null, speed: '30 ft.',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      saves: [], skills: {}, initiativeProf: 0,
      vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: '', languages: 'Common',
      cr: '1/4', legendaryUses: 3, traits: [], actions: [], bonusActions: [], reactions: [], legendaryActions: [],
      role: 'Reeve of Harrowmere',
      appearance: 'Fifties, broad and weathered, iron-grey hair under an oilskin hood, a ledger always under one arm.',
      personality: 'Practical, impatient with superstition, fair in a bargain and proud of it. Grief makes her brusque; fear makes her count things.',
      motivation: 'Get the light burning before the fog reaches the houses, and keep her village (and her plans) intact.',
      voice: 'Speaks in figures and deadlines: “Three nights, two missing, one reeve. Two hundred gold. Yes or no?”',
      secrets: 'Letters in her hall show she has offered a lowland merchant, Master Corvane, a share of drained fen land. She is embarrassed by this, not guilty of anything, and will admit it if confronted with a DC 12 Charisma (Persuasion or Intimidation) check.',
      hasStats: false,
    },
  };

  var ALDOUS = {
    kind: 'npc',
    name: 'Brother Aldous Fenn',
    summary: 'The old keeper of the Wyrmlight, held captive beneath his own tower by the apprentice he raised.',
    data: {
      description: 'Brother Aldous has tended the Wyrmlight for thirty-one years. He is a lamplighter-priest of the old founders’ order, the last one, and he knows more about the Ember Lantern and the Fogheart than anyone alive. He knows the dragon’s true name, too, and has never dared say it aloud.',
      size: 'Medium', type: 'Humanoid', typeTags: 'Human', alignment: 'Lawful Good',
      ac: 10, acNote: '', hitDice: 2, hpOverride: null, speed: '30 ft.',
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      saves: [], skills: {}, initiativeProf: 0,
      vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: '', languages: 'Common, Draconic',
      cr: '1/4', legendaryUses: 3, traits: [], actions: [], bonusActions: [], reactions: [], legendaryActions: [],
      role: 'Keeper of the Wyrmlight, lamplighter-priest',
      appearance: 'Seventy, stooped, bald with a white fringe, burn scars on both hands from decades of trimming a dragon’s flame.',
      personality: 'Gentle, scholarly, self-reproaching. He blames himself for not seeing Ilsabet’s grief for what it was and will beg the heroes to spare her.',
      motivation: 'Relight the beacon and save Ilsabet, in that order only if he must choose.',
      voice: 'Soft, precise, quotes the founders’ rule; pauses to catch his breath (he is cold and weak from three days in a cell).',
      secrets: 'He knows how to turn the lantern’s flame back to gold (his advice grants Advantage on the check) and he knows the full true name, Vaelthrys. He has always suspected that releasing the dragon would end the fog forever, and that the founders bound her out of fear rather than need.',
      hasStats: false,
    },
  };

  var EMBER_LANTERN = {
    kind: 'magic-item',
    name: 'Ember Lantern',
    summary: 'A blackened bronze lantern lit from a dragon’s heart-ember two centuries ago; its light cleaves fog and can flare to sear and blind.',
    data: {
      description: 'A hooded lantern of blackened bronze with panes of smoky dragon horn. Its flame was lit from the heart-ember of the fog dragon Vaelthrys and has never needed oil.\n\n**Undying Flame.** The lantern burns without fuel and water can’t put it out. While its hood is open it sheds Bright Light in a 30-foot radius and Dim Light for an additional 30 feet. As a Bonus Action you can close the hood, reducing the light to Dim Light in a 5-foot radius, or open it again.\n\n**Fog-Cleaving Light.** Nonmagical fog, mist and smoke can’t exist within the lantern’s Bright Light. Magical fog (such as the _Fog Cloud_ spell) is suppressed where it overlaps that Bright Light.\n\n**Flare.** The lantern has 3 charges. While holding it, you can take a Magic action and expend 1 charge to make it flare. Each creature of your choice in a 15-foot Emanation originating from you makes a DC 13 Constitution saving throw. On a failed save, a creature takes 2d6 Radiant damage and has the Blinded condition until the end of your next turn. On a successful save, it takes half as much damage only. Creatures made of fog or mist have Disadvantage on this save.\n\n**Turning the Flame.** A creature attuned to the lantern can spend 1 minute to turn its flame from gold to a cold blue, or back. In an emergency it can try as a Magic action instead, succeeding with a DC 13 Intelligence (Arcana) or Wisdom (Religion) check. While blue, the lantern’s light thickens fog instead of cleaving it, and its Flare deals Cold damage instead of Radiant. Its makers never meant it to burn blue.',
      category: 'Wondrous Item', baseItem: '', rarity: 'Uncommon', attunement: true, attunementBy: '',
      charges: 3, recharge: 'Regains 1d3 expended charges daily at dawn', curse: '',
    },
  };

  var LETTER_TO_TAM = 'Tam,\n' +
    'I know you cannot read this where you are, but Mother says writing helps.\n' +
    'Winter took you, and the mere kept you, and no one even found you to bury.\n' +
    'I hear you, though. Every night the fog comes in, I hear you at the window.\n' +
    'Let them call it grief. Brother Aldous says the fog only wears the faces we miss.\n' +
    'Lies, Tam. He keeps the light burning so that she cannot open her eyes.\n' +
    'Wouldn’t you burn a light too, if you were afraid of what she knows?\n' +
    'All the drowned are hers. She keeps them in her breath, safe and cold and waiting.\n' +
    'Keep waiting. I have read the founders’ book; I know where her heart is sleeping.\n' +
    'Every lamp can be turned. He taught me that himself.\n' +
    'Hold on a little longer. Three nights, and the fog will bring you home.\n' +
    'Even if they hate me for it.\n' +
    'Remember the reed boats? We will make them again in spring.\n' +
    '— Issy';

  var CH1 = {
    id: 'c1',
    title: 'Chapter 1: Harrowmere Under Fog',
    summary: 'The heroes reach Harrowmere at dusk on the third night of the fog. Reeve Odile Varn hires them to relight the Wyrmlight and find its keeper. In the village they can question the locals, uncover who really put out the light and why, and learn the founders’ legend before the drowned come walking up the lanes.',
    dmNotes: 'Let the players pick the order of the village locations; none is required, but each one gives a clue (see the clue table in the adventure notes). Run The Drowned in the Lanes when the investigation slows down, or when the heroes try to leave for the causeway, whichever comes first. The Fog Clock does not start until the heroes leave the village.',
    images: [],
    sections: [
      {
        id: 's1-1', kind: 'hook', title: 'The Reeve’s Bargain',
        playerText: 'The road drops off the moor and into white. One moment there are stars; the next, the fog closes over you like cold water, smelling of brine and old reeds. Somewhere ahead a bell is ringing, slow and steady, the way bells ring for the dead.\n\nHarrowmere appears in pieces: a lantern on a post, a roof, a dike wall slick with frost. People hurry between doors with torches held high, though the torchlight dies a few paces out. At the reeve’s hall a broad woman with a ledger under her arm is waiting on the step, as if she has been waiting for anyone at all.\n\n“You’re armed and you’re not from here,” she says. “Good. I need both.”',
        dmNotes: 'Reeve Odile Varn explains the situation in a few blunt sentences:\n• Three nights ago the Wyrmlight, the beacon on the island tower in the mere, went dark. The fog came in that night and has not lifted.\n• The keeper, Brother Aldous Fenn, has not been seen since. Neither has his apprentice, Ilsabet Morrow.\n• Two fishers walked into the fog yesterday. One came back and hasn’t spoken since. Last night, things were seen walking in the lanes by the water: “people who drowned years ago.”\n• The offer: 200 gp to relight the beacon and bring the keeper home, 50 gp now. She will go to 250 gp with a DC 13 Charisma (Persuasion) check.\n• The way: the old causeway (about a mile, half sunk) or Old Pell’s ferry, if anyone can get Pell to row.\n\nIf the heroes ask about the beacon: “It’s burned two hundred years. My grandmother said if it ever went out, the dragon would breathe again. I thought that was a story for children. I’m less sure tonight.”\n\nAlternative hooks: a hero is related to Brother Aldous; the heroes are caught by the fog on the road and Harrowmere is the only shelter; a temple sends them to check on its last lamplighter-priest.',
        fields: {},
      },
      {
        id: 's1-2', kind: 'npc', title: 'Reeve Odile Varn',
        playerText: '',
        dmNotes: 'Odile is the obvious suspect to suspicious players: she calls the Wyrmlight “an expensive relic” and letters in her hall (DC 12 Wisdom (Perception) or Intelligence (Investigation) if the heroes snoop) show she has offered a lowland merchant, Master Corvane, a share of the fen “once the old light is no longer needed.” She is innocent. Confronted, she goes red, admits it, and points out that she has two children asleep two streets from the water. A DC 12 Wisdom (Insight) check confirms she is telling the truth.\n\nShe knows that Ilsabet went to the island three days ago “to help the old man,” and that Ilsabet’s twin Tam drowned last winter. She has not connected the two.',
        fields: {
          role: 'Reeve of Harrowmere (quest giver, red herring)',
          appearance: 'Fifties, broad and weathered, iron-grey hair under an oilskin hood, a ledger always under one arm.',
          motivation: 'Get the light lit before the fog reaches the houses; protect her children and her plans.',
          voice: 'Talks in numbers and deadlines. Taps the ledger when she is nervous.',
        },
      },
      {
        id: 's1-3', kind: 'location', title: 'The Drowned Bell',
        playerText: 'The only inn in Harrowmere is low, warm and full: nobody wants to be alone tonight. A ship’s bell, green with age, hangs over the bar; someone has tied a sprig of rowan to its clapper so it cannot ring. Talk stops when you come in, then starts again, quieter.\n\nIn the corner, a big old man in a ferryman’s coat sits with his back to the room, staring into a cup he has not touched.',
        dmNotes: 'Rumours (give one per round of drinks or friendly conversation; a DC 10 Charisma (Persuasion) check gets two):\n1. “The fog has a voice. My cousin heard her dead husband calling her name from the reeds.” (True: it is the Breath’s lure.)\n2. “The founders killed a dragon out on the mere. Her heart’s buried under the tower.” (True.)\n3. “The reeve wants the fen drained and the tower torn down. Ask her who benefits.” (Misleading; see Odile.)\n4. “Ilsabet Morrow was asking old Mother Wick about the Pale Mother. That’s what the old folk call the dragon.” (True.)\n5. “The drowned walk where they used to live. Tam Morrow’s mother leaves her door unbarred, God help her.” (True; points to the Morrow house.)\n6. “Old Pell took someone out to the island the night the light went out. Look at him. That’s a guilty man.” (True; see What Old Pell Saw.)\n\nThe innkeeper, Bram Hollis, gives the heroes a free room and a hot meal for the promise of relighting the beacon.',
        fields: { features: 'Ship’s bell with a silenced clapper; peat fire; a back door onto the water lane (where the drowned come later); about twenty frightened villagers.' },
      },
      {
        id: 's1-4', kind: 'clue', title: 'What Old Pell Saw',
        playerText: 'The ferryman finally looks up. His eyes are red. “I didn’t know,” he says, before anyone asks him anything. “She said the old man had sent for her. She paid in keeper’s silver. How was I to know?”',
        dmNotes: 'Old Pell (seventies, huge, gentle, drinks when frightened) rowed Ilsabet Morrow to the island three nights ago, just after dusk. She carried a heavy satchel and paid with three silver coins stamped with the Wyrmlight’s tower mark (keeper’s stipend coins, which only Brother Aldous handles). Within an hour of landing her, Pell saw the beacon go out. He has told nobody, out of shame.\n\nGetting it out of him: a DC 13 Wisdom (Insight) check reveals guilt, not malice; then a DC 12 Charisma (Persuasion) check, or simple kindness played at the table, gets the story. Intimidation (DC 14) works but he will not row for them afterwards.\n\nIf the heroes win him over, Pell offers to row them to the island (see Chapter 2: the boat avoids navigation checks, but the wisp attacks on the water instead of on the causeway).',
        fields: { reveals: 'Ilsabet went to the island the night the light went out, carrying a heavy satchel and the keeper’s own silver.', foundBy: 'Talking to Old Pell at the Drowned Bell: Insight DC 13, then Persuasion DC 12 (or Intimidation DC 14).' },
      },
      {
        id: 's1-5', kind: 'location', title: 'The Morrow House',
        playerText: 'The Morrow cottage stands nearest the water, its door wide open to the fog. A thin woman sits on the step in a shawl, holding a lamp out at arm’s length toward the reeds, as if she is lighting someone’s way home.\n\n“Is it Tam?” she asks, then sees your faces. “No. No, of course not.”',
        dmNotes: 'Hester Morrow is Ilsabet’s and Tam’s mother. Tam drowned last winter when the ice broke under his reed boat; his body was never recovered. Ilsabet took it worst. “She stopped crying in the spring. I thought that meant she was better.”\n\nHester says Ilsabet went to the island three days ago and has not come back, and that “the last few weeks she spent every evening at the window, talking to the fog.” She lets the heroes see Ilsabet’s room: a narrow bed, charcoal drawings of a long pale dragon with closed eyes, a page of notes copied from an old book about “the turning of the lamp,” and a folded unsent letter under the pillow (The Letter to Tam).\n\nHester leaves the door open because she, too, has heard Tam’s voice. If the heroes close it and stay with her a moment, she weeps and thanks them. This is the house the drowned make for during The Drowned in the Lanes.',
        fields: { features: 'Open door facing the reeds; Ilsabet’s room with charcoal dragon drawings, copied notes on “the turning of the lamp” and the unsent letter.' },
      },
      {
        id: 's1-6', kind: 'clue', title: 'The Letter to Tam',
        playerText: LETTER_TO_TAM,
        dmNotes: 'Give the players the handout (see the assets: Ilsabet’s Letter to Tam). The hidden clue is an acrostic: the first letters of the twelve lines after the greeting spell I WILL WAKE HER.\n\nLet the players find it themselves. If they are stuck, a character who studies the letter can make a DC 14 Intelligence (Investigation) check to notice that the lines are oddly broken, as if each needed to begin with a particular letter.\n\nWhat the letter tells a careful reader: Ilsabet believes the fog keeps the drowned; she knows where “her heart is sleeping” (the Fogheart beneath the tower); “every lamp can be turned” (she has reversed the Ember Lantern); and “three nights” (tonight is the third night, so whatever she is doing ends at dawn).',
        fields: { reveals: 'Ilsabet put out the light on purpose and intends to wake the dragon beneath the tower before dawn.', foundBy: 'Under Ilsabet’s pillow in the Morrow house; the acrostic (I WILL WAKE HER) on reading or with a DC 14 Investigation check.' },
      },
      {
        id: 's1-7', kind: 'location', title: 'The Lamplighters’ Chapel',
        playerText: 'The chapel is a single whitewashed room, cold and spotless. Along one wall runs a faded mural: a long pale dragon coiled over a frozen lake, breathing white; a man in a lamplighter’s hood holding up a glowing lantern; and, last, a tall tower with a flame at its top and the dragon asleep beneath it, eyes closed. Words are painted under the mural, worn by two hundred years of reverent fingers.',
        dmNotes: 'The inscription reads: “Here Corran Hale bound the Pale One, VAEL—, whose breath is the fog. While the flame burns above, she sleeps below.” The rest of the name has been rubbed away by generations of hands.\n\nA DC 12 Intelligence (History or Religion) check recalls the legend: two centuries ago the fog dragon Vaelthrys made the mere her lair; Corran Hale and the founders killed her on the ice, but her last breath became a fog in which the dead did not rest. Hale took her heart-ember and buried it beneath the island tower, and lit the Ember Lantern from it.\n\nWith 15 or more, the character also knows that the founders’ rule held two remedies: “burn the flame above,” and a second one, deliberately left unwritten, that the order’s priests passed on by mouth. (It is the true name: see The Name in the Stone in Chapter 3.)\n\nA hero who knows the first half of the name and later finds the second half carved at the beacon can speak the whole name in the climax.',
        fields: { features: 'Mural of the binding of the dragon; inscription with the half-erased name “VAEL—”; spare lamp oil and candles the heroes may take.' },
      },
      {
        id: 's1-8', kind: 'encounter', title: 'The Drowned in the Lanes',
        playerText: 'The bell at the Drowned Bell rings once, though its clapper is tied. Then the dogs stop barking, all at once.\n\nShapes are coming up the water lane out of the fog: people, walking slowly, water running from their sleeves. Around them the fog itself moves wrongly, curling into small grasping knots that drift against the wind toward every light in the village.',
        dmNotes: 'Two fog-drowned walk up the lane toward the Morrow house; four mistlings swarm ahead of them, putting out torches and attacking anyone who stands in the way. Stage it in the lane between the inn and the Morrow cottage (about 60 feet of muddy lane, dike wall on one side, cottages on the other).\n\nThe fog-drowned are fishers drowned years ago; a villager may recognize one (“That’s Gil Harrow. We buried an empty coffin for him.”). Neither of them is Tam (he is at the tower; see Chapter 3).\n\nAfterwards, the villagers rally to the heroes. Odile pays the 50 gp advance if she has not already, and Hester Morrow begs them to find Ilsabet.',
        fields: {
          creatures: '4 Mistlings, 2 Fog-Drowned (see Monsters & Spells; homebrew from this adventure)',
          difficulty: 'Moderate',
          tactics: 'The mistlings come first, flitting through the fog to snuff torches (they treat any open flame as a target) and using Melt into Mist to hide between attacks. The fog-drowned walk straight for the Morrow house and grapple whoever blocks them. Terrain: mud (no penalty), a 4-foot dike wall (half cover), a rain barrel that can be tipped (Difficult Terrain in a 10-foot square), torches in brackets. The fog-drowned fight until destroyed; the mistlings scatter into the fog when both drowned are down.',
        },
      },
    ],
  };

  var CH2 = {
    id: 'c2',
    title: 'Chapter 2: The Causeway',
    summary: 'The heroes cross a mile of drowned causeway (or row with Old Pell) through the thickest fog. The Breath of Vaelthrys tries to lure them off the path with the voices of the dead, and a will-o’-wisp and two giant toads lie in wait where the stones run out.',
    dmNotes: 'The Fog Clock starts now (see the adventure notes): the heroes have 3 marks before dawn. Getting lost costs 1 mark; so does a short rest anywhere before the Undercroft.\n\nIf the heroes take Pell’s boat, skip the navigation check and run Lights on the Causeway on the water: the wisp leads the toads to the boat, which can be overturned (DC 12 Strength save for the boat, made by the rower; on a failure everyone is in 5-foot-deep water).',
    images: [],
    sections: [
      {
        id: 's2-1', kind: 'scene', title: 'Into the Fog',
        playerText: 'Past the last dike the world disappears. The fog is so thick that the person in front of you is a grey ghost at ten paces. Sound does strange things: water drips somewhere behind you, then somewhere far ahead. The causeway stones are slick and green, and every few yards the path dips under a skin of black water before rising again.',
        dmNotes: 'The fog (while the Wyrmlight is dark): the area within 30 feet of a creature is Lightly Obscured, and everything beyond 30 feet is Heavily Obscured. Torches and lanterns light only their own radius; the fog swallows light beyond 30 feet. Only the Ember Lantern, burning gold, can cut through it.\n\nNavigation: the causeway is about a mile long and takes an hour. Have the group make one DC 12 Wisdom (Survival) group check (a guide from the village, or a rope tied between the heroes, grants Advantage). On a failure, the heroes wander onto the mudflats, lose 1 Fog Clock mark, and each must succeed on a DC 12 Strength (Athletics) check or gain 1 Exhaustion level from hauling themselves out of the sucking mud.',
        fields: {},
      },
      {
        id: 's2-2', kind: 'location', title: 'The Sunken Causeway',
        playerText: 'The causeway is old work: great fitted blocks laid on oak piles, wide enough for a cart. In places the blocks have sunk or slid and you step from stone to stone over black water. Reeds whisper on both sides, taller than a man.',
        dmNotes: 'Hazard: Sucking Mire. Off the causeway, the mudflats are Difficult Terrain. A creature that ends its turn in the mire must succeed on a DC 12 Strength saving throw or have the Restrained condition as it sinks to the knees. A Restrained creature (or an ally adjacent to it) can take an action to make a DC 12 Strength (Athletics) check, freeing it on a success.\n\nThe gaps where blocks have slid are 5 to 10 feet wide and lead to water 5 feet deep; jumping them takes a running start or a DC 10 Strength (Athletics) check.',
        fields: { features: 'Causeway 10 ft. wide; gaps over 5-ft.-deep water; mudflats (Difficult Terrain, Sucking Mire) and reeds on both sides; Heavily Obscured beyond 30 ft.' },
      },
      {
        id: 's2-3', kind: 'scene', title: 'A Voice in the Reeds',
        playerText: 'Halfway across, someone calls your name.\n\nNot shouted: spoken, close, from the reeds just off the path, in a voice you have not heard in years and never expected to hear again. It says it is cold. It says it has been waiting so long. It asks you to come and take its hand.',
        dmNotes: 'This is the Breath of Vaelthrys testing the heroes, the same lure that took Ilsabet. Choose the hero with the most poignant backstory loss (or ask the player beforehand, “Who have you lost?”). That hero must succeed on a DC 13 Wisdom saving throw or spend their next turn stepping off the causeway into the mire (see The Sunken Causeway) toward the voice. Others can restrain them.\n\nA DC 13 Wisdom (Insight) check spots that the voice is wrong: it gets small details wrong, and it never uses warmth, only need. This is a valuable clue for the climax: the fog only wears the faces of the dead. A hero who tells Ilsabet about this experience gains Advantage on checks to persuade her.',
        fields: {},
      },
      {
        id: 's2-4', kind: 'encounter', title: 'Lights on the Causeway',
        playerText: 'A light bobs ahead, warm and yellow, exactly where the path should be. For a heartbeat it looks like the beacon, relit. Then it moves sideways, off the stones, and waits for you to follow.\n\nThe reeds on either side of the path heave. Something big and wet shifts its weight in the water.',
        dmNotes: 'Where the causeway dips under water for 20 feet (water 2 feet deep, Difficult Terrain), a will-o’-wisp tries to lead the heroes off the stones into the mire, where two giant toads lie submerged. The wisp feeds on the dying; the toads feed on whatever falls in.\n\nIf the heroes are in Pell’s boat, the toads try to overturn it (see the chapter notes) and the wisp attacks whoever is in the water.',
        fields: {
          creatures: '1 Will-o’-Wisp, 2 Giant Toads (5e 2024 rules)',
          difficulty: 'Moderate',
          tactics: 'The wisp starts 30 feet off the path, glowing like the beacon, then uses Vanish and Shocks anyone who leaves the stones; it uses Consume Life on any hero at 0 Hit Points and flees at 10 Hit Points or fewer. The toads begin submerged in the mire on either side of the flooded stretch (they have Advantage on their first attacks if unnoticed; a passive Perception of 13 or higher notices the ripples), Bite to grapple and then Swallow. A swallowed hero can escape only once the toad dies, so focus fire matters. Terrain: flooded causeway (Difficult Terrain), Sucking Mire off the stones, reeds (Lightly Obscured), fog beyond 30 feet.',
        },
      },
      {
        id: 's2-5', kind: 'reward', title: 'What the Toads Swallowed',
        playerText: 'Cut open, the larger toad yields a sodden leather bundle, and a lantern-hook with a few links of chain: the remains of someone who did not reach the island.',
        dmNotes: 'The bundle belonged to Jory Fenwick, the fisher who did not come back yesterday (the reeve mentioned him). It holds 18 gp, a Potion of Healing in a stoppered horn, and a fisher’s knife (Dagger). Returning the knife to his family in Harrowmere earns the heroes the village’s lasting gratitude.\n\nBeyond the flooded stretch, the causeway climbs out of the water to the broken gate of the Wyrmlight (Chapter 3).',
        fields: { treasure: '18 gp, 1 Potion of Healing, a fisher’s knife (Dagger)' },
      },
    ],
  };

  var INSCRIPTION = 'WHILE THIS FLAME BURNS ABOVE, SHE SLEEPS BELOW.\nKEEP IT LIT, AND KEEP HER NAME UNSPOKEN:\nFOR HER NAME, SPOKEN OVER HER HEART, SENDS HER HOME.\n— C. H.\n\n(On the underside of the cradle, scratched small:) …THRYS';

  var CH3 = {
    id: 'c3',
    title: 'Chapter 3: The Wyrmlight',
    summary: 'The causeway ends at the broken gate of the Wyrmlight, a ruined round tower inside a crumbling curtain wall. Ilsabet’s drowned wardens guard the yard, among them her brother Tam. The keeper’s shed and the dark beacon above give up the last clues: how the lantern was turned and the second half of the dragon’s name.',
    dmNotes: 'Use the battle map “The Wyrmlight: Ruined Watchtower and Yard” (FOD Originals; area numbers below match its key). The heroes can explore the yard, shed and beacon in any order; the encounter starts when they cross the yard (area 2) or approach the shrine (area 10).',
    images: [],
    sections: [
      {
        id: 's3-1', kind: 'location', title: 'The Tower and Yard',
        playerText: 'The causeway climbs out of the water to a gate between two squat towers. One gate leaf hangs from a single hinge; the other lies in the mud. Beyond, a yard of trampled grass and broken stone, and the Wyrmlight itself: a round tower of grey stone, its top lost in the fog, its north-east side slumped into rubble. No light shows anywhere.\n\nIn the middle of the yard someone has built a ring of stones around a small cairn, and set candles on it. The candles burn blue.',
        dmNotes: 'Map key (The Wyrmlight battle map):\n1. Causeway & Gate. A plank-bridged gap at the causeway’s end; the gatehouse towers give half cover.\n2. The Yard. Open ground, a worn path to the tower door. Fog banks drift through (Lightly Obscured).\n3. North Breach. Collapsed wall; rubble is Difficult Terrain and gives half cover.\n4. Old Well. 40 feet deep to black water; the bucket rope is sound.\n5. Keeper’s Shed. Roofless stone hut (see The Keeper’s Shed).\n6. Tower Hall. Flagstone ground floor; brazier stand, table, door to the west. The north-east wall has collapsed.\n7. Spiral Stair. Up 60 feet to the beacon (see The Dark Beacon); down into the Undercroft (Chapter 4).\n8. Dock & Water Gate. Plank dock and a moored rowboat (Pell’s boat lands here).\n9. Reed Shallows. Water 2–5 feet deep, reeds are Difficult Terrain and Lightly Obscure.\n10. Shrine of the Pale Mother. Ilsabet’s cairn: a ring of stones, blue candles, offerings of shells, a child’s reed boat and a lock of dark hair.',
        fields: { features: 'Broken gate and gatehouse; open yard with fog banks; well; roofless shed; ruined round tower with a spiral stair up to the beacon and down to the Undercroft; dock; reed shallows; Ilsabet’s blue-candled shrine.' },
      },
      {
        id: 's3-2', kind: 'encounter', title: 'Wardens of the Yard',
        playerText: 'The blue candles flare. From the well, from the reeds, from the shadow of the shed, figures rise and turn toward you: drowned men and women in rotted oilskins. The last of them is only a boy, nineteen at most, in a fisher’s smock, with something small hanging on a cord at his throat.',
        dmNotes: 'Two fog-drowned and two mistlings guard the yard for Ilsabet. One of the fog-drowned is Tam Morrow (same statistics). He wears a pendant: a little boat carved from bog oak, with ISSY cut into the keel (see The Boy in the Fisher’s Smock).\n\nThis is a Low encounter by design: it gives the heroes a chance to recover and a choice. A hero who recognizes Tam from Hester’s description (DC 10 Wisdom (Insight), or automatically if they saw the drawings) may want to stop him without destroying the body. A fog-drowned reduced to 0 Hit Points by a melee attack can be left “sleeping” in the mud instead of exhaled; it does not use Drowned Lungs.',
        fields: {
          creatures: '2 Fog-Drowned (one is Tam Morrow), 2 Mistlings',
          difficulty: 'Low',
          tactics: 'The mistlings hang in the fog bank near the shrine and dart at anyone carrying a light. The fog-drowned rise from the well (area 4) and the reeds (area 9) and close on the nearest hero; they try to grapple and haul victims toward the water. If a hero knocks over the shrine’s candles (an action), the mistlings lose their Advantage on Stealth for the rest of the fight. Rubble at the breach and the gatehouse give half cover.',
        },
      },
      {
        id: 's3-3', kind: 'clue', title: 'The Boy in the Fisher’s Smock',
        playerText: 'The pendant is a tiny boat carved from black bog oak, worn smooth by a thumb. On the keel, in careful letters: ISSY.',
        dmNotes: 'This is the strongest lever in the adventure. Tam carved the boat for his sister; she carved a matching one for him (the one on the shrine). Showing Ilsabet the pendant, together with the plain fact that her brother’s body walked out of the reeds to attack strangers, lets the heroes persuade her without a check (see Ilsabet Morrow in Chapter 4).',
        fields: { reveals: 'The “Tam” in the fog is not Tam: his body is a fog-drowned, used by the Breath as a warden.', foundBy: 'On the fog-drowned boy in the yard (Wardens of the Yard).' },
      },
      {
        id: 's3-4', kind: 'clue', title: 'The Keeper’s Shed',
        playerText: 'The shed’s roof beam has come down across the room. Under it, a cot with the blankets thrown back, a table with two cups, and a shelf of books swollen with damp. One cup still holds a dark, sweet-smelling sludge.',
        dmNotes: '• The cups: a DC 11 Wisdom (Medicine) or Intelligence (Nature) check, or anyone proficient with an Herbalism Kit, identifies nightroot, a strong sleeping draught. Brother Aldous was drugged, not killed.\n• The founders’ book: a heavy ledger-like volume, The Rule of the Wyrmlight. A page has been cut out with a knife; the stub shows the heading “Of the Turning of the Flame.” The facing page reads: “The flame lit from her heart may feed her or bind her. Gold binds. Blue feeds. Never let it burn blue above her.”\n• Aldous’s journal, last entry three days old: “I. asks again about the Pale Mother and about Tam. I have told her the fog wears the faces we miss, and she looked at me as though I had struck her. I must speak with Hester. Tea, then bed.”',
        fields: { reveals: 'Aldous was drugged with nightroot; the lantern’s flame can be turned from gold (binds) to blue (feeds); Ilsabet took the page.', foundBy: 'Searching the keeper’s shed (area 5); Medicine/Nature DC 11 for the tea.' },
      },
      {
        id: 's3-5', kind: 'location', title: 'The Dark Beacon',
        playerText: 'Sixty feet of spiral stair bring you out under the sky, or what should be the sky. The beacon platform is a ring of stone with a waist-high parapet, frosted white. In its centre stands an iron cradle, empty, glittering with rime. Below the parapet there is nothing but fog, an endless grey sea, and far off, a few faint smudges of light: Harrowmere, waiting.',
        dmNotes: 'The cradle held the Ember Lantern. Iron bands on it are engraved with Corran Hale’s rule (see The Name in the Stone). Frost on the platform is so cold it burns: a creature that touches the cradle bare-handed takes 1 Cold damage.\n\nOnce the Ember Lantern is turned gold, it must be set back in this cradle to relight the beacon (Ending: The Light Rekindled).',
        fields: { features: 'Open platform 60 ft. up; frosted parapet; empty iron cradle engraved with the founders’ rule; view over the fog toward Harrowmere.' },
      },
      {
        id: 's3-6', kind: 'clue', title: 'The Name in the Stone',
        playerText: INSCRIPTION,
        dmNotes: 'Give the players the handout (assets: Corran Hale’s Inscription). The scratched letters “…THRYS” on the underside of the cradle are only found by someone who looks (DC 12 Wisdom (Perception), or automatically if a player says they check underneath or clean off the frost).\n\nCombined with “VAEL—” from the chapel mural, the heroes have the dragon’s true name: Vaelthrys. If they missed the chapel, Brother Aldous can supply the rest in Chapter 4, and an Arcana or History check (DC 15) lets a hero remember the name from old ballads.',
        fields: { reveals: 'The second half of the dragon’s true name, and that speaking it over her heart (the Fogheart) sends her home forever.', foundBy: 'Engraved on the beacon cradle; “…THRYS” scratched beneath it (Perception DC 12).' },
      },
      {
        id: 's3-7', kind: 'scene', title: 'The Way Down',
        playerText: 'At the foot of the spiral stair, where the tower floor should be solid, the steps keep going down. Cold air breathes up from below, carrying a low voice chanting in a language like cracking ice, and a faint blue glow.',
        dmNotes: 'Ilsabet is chanting in Draconic: “Mother, open your eyes. Mother, give them back.” Anyone who understands Draconic hears it.\n\nIf the heroes are hurt, this is the last sensible place for a short rest, but it costs 1 Fog Clock mark. Check the clock when they descend: if no marks remain, the Breath has already risen (see Chapter 4).',
        fields: {},
      },
    ],
  };

  var CH4 = {
    id: 'c4',
    title: 'Chapter 4: The Undercroft',
    summary: 'Beneath the tower lies the founders’ crypt. The heroes free Brother Aldous, brave a frost-rune trap and find Ilsabet in the Hall of the Last Breath, feeding the dragon’s heart with the blue-burning Ember Lantern. As the Breath of Vaelthrys rises, they must choose: bind the dragon again, or speak her name and send her home.',
    dmNotes: 'Use the map “The Undercroft of the Wyrmlight” (FOD Originals; area numbers below match its key). Fog Clock: if at least 1 mark remains when the heroes enter area 9, they arrive as the Breath begins to take shape and Ilsabet can still be reached. If no marks remain, the rite is complete: the Breath is already risen with 20 temporary Hit Points, and Ilsabet lies unconscious at the altar (stable, 0 Hit Points) and takes no part in the fight.',
    images: [],
    sections: [
      {
        id: 's4-1', kind: 'location', title: 'The Upper Vaults (Areas 1–4)',
        playerText: 'The stair opens into a vaulted chamber, its walls furred with frost. Beyond it, a long hall of stone coffins stretches into the blue gloom, their lids carved with hooded figures holding lanterns to their chests.',
        dmNotes: '1. Stair Foot. The spiral stair from the tower. Frost on every surface; the heroes’ breath clouds.\n2. Hall of the Founders. Six sarcophagi of the founders, each lid carved with a lamplighter holding a lantern; four pillars. One lid (Corran Hale’s, south-east) has been pushed aside: Ilsabet took the founder’s stone key from his hands. A DC 13 Intelligence (Investigation) check of his empty hands and the dust shows where a key lay.\n3. Flooded Ossuary. Water 3 feet deep (Difficult Terrain) among bone niches; a dry strip along the north wall. Harmless, but creepy: skulls bob. A corridor south leads to the Drowned Cells.\n4. Founders’ Vault. A locked iron door (DC 15 Dexterity check with Thieves’ Tools, or Hale’s stone key, which Ilsabet carries). Inside: the order’s treasure (see Treasure and Milestone).',
        fields: { features: 'Frost everywhere; six sarcophagi and four pillars in area 2; 3-ft.-deep water in area 3; locked iron door to area 4 (Thieves’ Tools DC 15 or the stone key).' },
      },
      {
        id: 's4-2', kind: 'location', title: 'Frost-Rune Passage and the Chapel of the Ember (Areas 5–6)',
        playerText: 'South of the hall a passage runs down toward the glow. Three circles are cut into its floor, their lines filled with something that glitters like powdered ice. To the east, a side door stands ajar on a small chapel where two braziers stand cold either side of a stone altar.',
        dmNotes: '5. Frost-Rune Passage (trap). Three warding runes (marked on the map) were laid by the founders to keep anyone but a keeper from the heart. A creature that enters a rune’s square without speaking the keepers’ word (“Light”) triggers it: DC 13 Constitution saving throw, taking 9 (2d8) Cold damage and having its Speed halved until the end of its next turn on a failure, or half damage on a success. Spotting the runes: DC 12 Wisdom (Perception); understanding them: DC 13 Intelligence (Arcana), which also reveals they are keyed to a spoken word. Aldous knows the word; so does Ilsabet. Steps at the passage’s end lead down into area 9.\n6. Chapel of the Ember. Pews, two cold braziers and an altar with a red glass ember. A painted wall shows the dragon breathing fog over the mere and a lamplighter facing her with an open lantern. A hero who lights both braziers (any fire) and spends a short rest here regains 1 extra Hit Die; the order’s blessing still lingers. Under the altar cloth: a Spell Scroll of Protection from Evil and Good, left by Aldous for emergencies.',
        fields: { features: 'Three frost runes in the passage (trap, DC 13 Con, 2d8 Cold; password “Light”); steps down to area 9; chapel with altar, braziers and the scroll under the altar cloth.' },
      },
      {
        id: 's4-3', kind: 'npc', title: 'Brother Aldous Fenn (Areas 7–8)',
        playerText: 'Behind the bars of the middle cell, an old man in a lamplighter’s robe sits wrapped in every blanket the crypt could spare, his lips blue. He raises his head at your lights. “Please,” he says. “Tell me you have not hurt her.”',
        dmNotes: '7. Drowned Cells. Three barred cells; Brother Aldous is in the middle one, chained but alive (1 Hit Point, two Exhaustion levels from cold). The cell is locked (DC 12 Thieves’ Tools, or DC 15 Strength to bend the bars).\n8. Bone Bridge. An underground sump crosses the cavern east of the cells; a narrow bridge of lashed bones spans it. Crossing is safe at walking pace; a creature that Dashes or is shoved must succeed on a DC 10 Dexterity saving throw or fall into the cold water (5 feet deep, swift; 1d6 Cold damage). This is a back way into area 9.\n\nWhat Aldous tells the heroes, if freed and warmed:\n• Ilsabet drugged him and turned the flame blue to feed the Fogheart; the Breath will rise fully at dawn.\n• To bind the Breath again, the lantern must be turned gold (he can explain how: Advantage on the check) and the Breath beaten down while it burns gold. Then the lantern goes back in the beacon cradle.\n• He knows the true name. He has never spoken it. “Hale wrote that it sends her home. He also wrote that he was afraid of what home means for a dragon. I have wondered, these thirty years, whether he bound her out of fear rather than need.”\n• Above all: “She is not wicked. She is grieving. Please.”\n\nAldous is too weak to fight, but he can follow the heroes and shout advice.',
        fields: {
          role: 'Keeper of the Wyrmlight, captive',
          appearance: 'Seventy, bald with a white fringe, burn-scarred hands, blue with cold.',
          motivation: 'Save Ilsabet; see the light relit (or, perhaps, finally end the binding).',
          voice: 'Soft and precise; quotes the founders’ rule; stops to catch his breath.',
        },
      },
      {
        id: 's4-4', kind: 'npc', title: 'Ilsabet Morrow',
        playerText: 'A young woman kneels at the centre of the rune circle, a bronze lantern raised in both hands. Its flame burns a cold, impossible blue, and the fog pours toward it like water down a drain, into the red stone on the altar before her. She does not turn around. “Don’t,” she says. “He’s almost here. Can’t you hear him?”',
        dmNotes: 'Ilsabet can be talked down. It takes three successes on Charisma (Persuasion) or Wisdom (Insight) checks at DC 13 before she suffers three failures; each attempt is an action in combat (or a quick exchange before it, if the heroes approach peacefully). Grant Advantage for: telling her about the voice on the causeway, Aldous pleading with her, quoting her own letter back to her. Showing her Tam’s pendant and telling her what wore his body is an automatic success on all three.\n\nIf she is persuaded: she turns on the Breath and fights at the heroes’ side, and she can perform either ending action (turning the lantern or speaking the name). If the heroes fail, or attack her first, she fights to protect the rite until reduced to half her Hit Points, then tries again to reach the lantern; at 0 Hit Points she falls unconscious rather than dying unless the heroes intend otherwise.',
        fields: {
          role: 'Apprentice keeper; the one who put out the light',
          appearance: 'Nineteen, thin and pale, frost in her dark braid, wearing her drowned brother’s fisher’s coat.',
          motivation: 'Bring her twin brother Tam back from the fog.',
          voice: 'Low and fast, finishes your sentences; “Brother Aldous taught me that.”',
        },
      },
      {
        id: 's4-5', kind: 'location', title: 'The Hall of the Last Breath (Area 9)',
        playerText: 'The hall is round and very cold. Four pillars hold up a domed ceiling lost in mist. A great circle of runes is cut into the floor, and in its centre, on a low altar, lies a stone the size of a man’s heart: deep red, cracked, and pulsing slowly with a light that does not warm. The fog in the room is moving, all of it, in one slow spiral toward that stone, and above it, something enormous is beginning to uncoil.',
        dmNotes: '9. Hall of the Last Breath. Circular, 45 feet across, ceiling 30 feet high. The Fogheart lies on the altar in the centre. The Ember Lantern, burning blue, is in Ilsabet’s hands (or on the altar if she is disabled). The whole hall is Lightly Obscured by fog while the lantern burns blue. A secret door (DC 14 Wisdom (Perception)) in the east wall opens onto area 10.\n10. Sump Tunnel. A low, partly flooded tunnel to the mere: the founders’ escape route, and a way out for heroes who need to flee.\n\nThe Fogheart: a Tiny object, AC 15, 30 Hit Points, immune to all damage except Radiant and Force while the lantern burns blue. Destroying it with force alone ends the Breath but does not free the dragon: its fog bursts out (each creature in the hall takes 10 (3d6) Cold damage) and the mere’s fog thins over a month. Treat this as a version of Ending: The Light Rekindled without the lantern needing to go back in the cradle.',
        fields: { features: 'Round hall 45 ft. across; four pillars (half cover); rune circle with the Fogheart on its altar; Lightly Obscured while the lantern burns blue; secret door east to the sump tunnel (area 10).' },
      },
      {
        id: 's4-6', kind: 'encounter', title: 'The Last Breath',
        playerText: 'The red stone cracks a little wider. The spiral of fog rises, thickens, takes a shape: a long horned head, a coiling neck, two pale eyes like holes in ice. When it speaks, it speaks in all your dead voices at once.\n\n“Little lamplighters. You are too late to put me out.”',
        dmNotes: 'The climax has two ways to win, and they compete for the heroes’ actions. Explain them through Aldous’s shouted advice, the inscriptions, and what the heroes have learned.\n\nBIND THE BREATH. A creature holding the Ember Lantern takes a Magic action and makes a DC 13 Intelligence (Arcana) or Wisdom (Religion) check to turn its flame gold (Advantage with Aldous’s help; Ilsabet succeeds automatically). While it burns gold, the Breath loses its resistance to Bludgeoning, Piercing and Slashing damage within the lantern’s Bright Light, and the hall’s fog clears. Reduce the Breath to 0 Hit Points while the lantern burns gold and it is drawn back into the Fogheart, which goes dark and sleeps. (While the lantern burns blue, the Breath simply reforms; see its Bound to the Fogheart trait.)\n\nSEND HER HOME. A creature touching the Fogheart takes a Magic action to speak the true name, Vaelthrys, and takes 7 (2d6) Cold damage as the heart answers. When the name has been spoken in three different rounds (by anyone), the Fogheart breaks open, the Breath stops fighting and the dragon is released. Without the full name, nothing happens. The Breath knows what the name means: it focuses on whoever touches the heart.\n\nIlsabet: see her section. If persuaded, she can do either.',
        fields: {
          creatures: '1 Breath of Vaelthrys, Ilsabet Morrow (unless persuaded), 2 Mistlings',
          difficulty: 'High',
          tactics: 'Round 1: the Breath finishes forming (it acts last in round 1) while the mistlings and Ilsabet act normally. The Breath opens with Grave-Fog Breath on the largest group, uses Voice of the Drowned on whoever holds the lantern or touches the Fogheart, and keeps Frost Claw (reach 10 ft.) on anyone near the altar. It never leaves the Fogheart’s side. Ilsabet stays behind a pillar, casts Hold Person on the strongest-looking hero and Fog Steps away from melee. The mistlings go for light sources and spellcasters. Pillars give half cover. If a hero grabs the lantern from Ilsabet (a contested Strength (Athletics) check against her Strength (Athletics) or Dexterity (Acrobatics)), she turns all her attention to getting it back.',
        },
      },
      {
        id: 's4-7', kind: 'scene', title: 'Ending: The Light Rekindled',
        playerText: 'The great shape tears apart like fog in a gale and pours, screaming in a hundred voices, back into the red stone. The stone darkens to the colour of old blood and is still.\n\nWhen you carry the lantern up the long stair and set it in its cradle, the gold flame leaps up and up, and the fog over the mere lies down like a dog that has been called to heel. By the time the sun clears the moor, you can see Harrowmere’s roofs from the beacon: every door open, every person out in the lanes, looking up at the light.',
        dmNotes: 'The heroes have bound the Breath again. The fog withdraws to the mere by morning and the fog-drowned sink back into the mud.\n\n• Odile pays the full fee (200 gp, or 250 gp if bargained), and adds 100 gp more if Aldous is alive: “The old man keeps the light. That is worth paying for.”\n• The Ember Lantern stays in the beacon. Aldous, if he lives, takes Ilsabet back as his apprentice if the heroes spared her; she will keep the light for the rest of her life, and knows why.\n• The dragon still sleeps beneath the tower. One day, someone else will turn the flame.',
        fields: {},
      },
      {
        id: 's4-8', kind: 'scene', title: 'Ending: Sent Home',
        playerText: 'On the third speaking, the red stone splits from end to end with a sound like river ice breaking in spring.\n\nThe Breath stops. For a long moment it hangs above you, and its eyes are no longer holes in ice; they are old and very tired. It lowers its great misty head until it is close enough to touch, breathes out once, softly, warm for the first time in two hundred years, and is gone.\n\nAll through the Undercroft, all across the mere, the fog lifts like a sheet pulled off a bed. And in the hall, for a moment only, a boy in a fisher’s smock stands beside Ilsabet Morrow, smiling, and says something only she can hear.',
        dmNotes: 'The dragon is released, and the fog of Harrowmere is gone forever. The fog-drowned are only bodies again; the villagers can finally bury them, Tam among them.\n\n• The Wyrmlight is no longer needed. Aldous gives the heroes the Ember Lantern (“It has done its duty. Let it light someone’s road.”). It still works as described, but it can no longer be turned blue.\n• Odile pays the fee, a little uneasy: without the fog, the mere will begin to drain and freeze like any other fen, Harrowmere will change, and her merchant will be very interested.\n• If Ilsabet was persuaded, she says goodbye to her brother. She stays in Harrowmere, and she is all right, eventually.\n• Optional follow-up: with the fog gone, the village is visible from the old smugglers’ road. See the FOD Originals encounter “Toll of the Grey Bridge.”',
        fields: {},
      },
      {
        id: 's4-9', kind: 'scene', title: 'Ending: The Fog Comes In',
        playerText: 'You come up out of the dark onto the causeway, and behind you the Wyrmlight is a pillar of grey. The fog does not drift any more. It flows, a slow white tide rolling over the reeds toward the village, and somewhere inside it something vast laughs in your mother’s voice.',
        dmNotes: 'If the heroes flee (the sump tunnel, area 10, leads to the mere) or fall, the Breath is fully risen at dawn. The fog rolls over Harrowmere; villagers who do not flee become fog-drowned within days.\n\nThis need not end the story: Aldous (if rescued) knows the rite can still be reversed while the Fogheart exists, and the heroes can return after a long rest. The Breath has 20 temporary Hit Points and four mistlings now attend it; Ilsabet, if she survived, has become a fog-drowned herself.',
        fields: {},
      },
      {
        id: 's4-10', kind: 'reward', title: 'Treasure and Milestone',
        playerText: 'Behind the iron door of the founders’ vault: two iron-bound chests, a heap of old coins, a silver censer black with age, and a rack of stoppered vials still sealed with the order’s wax.',
        dmNotes: 'Founders’ Vault (area 4): 140 gp and 300 sp in old coin, three moonstones (50 gp each), a silver censer shaped like a lantern (25 gp), 2 Potions of Healing and a Spell Scroll of Misty Step.\nChapel of the Ember (area 6): Spell Scroll of Protection from Evil and Good.\nIlsabet carries Corran Hale’s stone key (opens the vault) and the torn page “Of the Turning of the Flame.”\nReward: 200–350 gp from Reeve Odile (see the endings). The Ember Lantern: the heroes keep it in Ending: Sent Home.\n\nMilestone: the heroes advance one level at the end of the adventure (level 3 to 4, or level 4 to 5).',
        fields: { treasure: '140 gp, 300 sp, 3 moonstones (50 gp each), silver censer (25 gp), 2 Potions of Healing, Spell Scroll of Misty Step, Spell Scroll of Protection from Evil and Good; 200–350 gp reward; Ember Lantern (Ending: Sent Home)', milestone: 'Advance one level at the end of the adventure.' },
      },
    ],
  };

  // Map keys, shared by the adventure's map assets and the two map listings.
  var WYRMLIGHT_LEGEND = '1. Causeway & Gate. A stone causeway 10 ft. wide runs in from the west over 5-ft.-deep water; one stretch of missing stones is bridged by two loose planks (DC 10 Dexterity save if Dashing or shoved, or fall into the water). Two squat gatehouse towers flank a broken gate (half cover).\n' +
    '2. The Yard. Open, trampled ground with a worn path from the gate to the tower door. Drifting fog banks are Lightly Obscured.\n' +
    '3. North Breach. A 15-ft. collapse in the curtain wall. Rubble is Difficult Terrain and gives half cover; a creature can climb out onto the fen this way.\n' +
    '4. Old Well. Stone-lipped, 40 ft. deep to black water; sound bucket rope. Something can climb out of it.\n' +
    '5. Keeper’s Shed. A roofless stone hut with a fallen roof beam (Difficult Terrain), a cot, a table and a shelf of books. The doorway faces north.\n' +
    '6. Tower Hall. The round tower’s flagstone ground floor (about 30 ft. across inside walls 3–4 ft. thick), with a brazier stand and a table. The west door stands open; the north-east wall has collapsed into rubble (Difficult Terrain), leaving a second way in. Arrow slits give three-quarters cover to anyone shooting out.\n' +
    '7. Spiral Stair. Climbs 60 ft. to the beacon platform and descends into the crypt below (the Undercroft). Fighting on the stair: one creature per step, half cover from the central post.\n' +
    '8. Dock & Water Gate. A gap in the south wall between two stone posts leads onto a plank dock with a moored rowboat. The dock end is 10 ft. above 5-ft.-deep water.\n' +
    '9. Reed Shallows. Water 2–5 ft. deep; reeds are Difficult Terrain and Lightly Obscure creatures among them.\n' +
    '10. Shrine of the Pale Mother. A ring of nine stones around a small cairn with candles and offerings. A creature can knock the candles over as an action.';

  var UNDERCROFT_LEGEND = '1. Stair Foot. The spiral stair comes down from the tower above. Frost on every surface.\n' +
    '2. Hall of the Founders. A 50-by-40-ft. hall with four pillars (half cover) and six stone sarcophagi of the founders (3 ft. high, half cover). The south-east lid has been pushed aside.\n' +
    '3. Flooded Ossuary. Water 3 ft. deep (Difficult Terrain) among bone niches; a dry strip runs along the north wall, with rubble from a collapsed shelf in the north-west corner.\n' +
    '4. Founders’ Vault. Behind a locked iron door (DC 15 Dexterity check with Thieves’ Tools, or the founder’s stone key): chests, coins and the order’s stores.\n' +
    '5. Frost-Rune Passage. A 10-ft.-wide passage with three warding runes cut into the floor (trap: DC 13 Constitution save, 9 (2d8) Cold damage and Speed halved until the end of the creature’s next turn on a failure, half damage on a success; spotted with DC 12 Wisdom (Perception); a spoken password disarms them). Steps at the south end lead down into area 9.\n' +
    '6. Chapel of the Ember. Pews, two braziers and a stone altar before a painted wall. A door connects it to the passage.\n' +
    '7. Drowned Cells. A guard room and three barred cells (locked: DC 12 Thieves’ Tools or DC 15 Strength to bend the bars), with wall shackles.\n' +
    '8. Bone Bridge. A rough cavern split by a swift underground sump (5 ft. deep, cold: 1d6 Cold damage on falling in) and crossed by a narrow bridge of lashed bones (DC 10 Dexterity save if Dashing or shoved). It opens into area 9.\n' +
    '9. Hall of the Last Breath. A round hall 45 ft. across with a 30-ft. domed ceiling, four pillars (half cover) and a great rune circle around a low altar. A secret door (DC 14 Wisdom (Perception)) in the east wall leads to area 10.\n' +
    '10. Sump Tunnel. A low, winding tunnel that floods as it runs east (water 2–4 ft. deep) and comes out under the bank of the mere. An escape route, or a way in for those who know of it.';

  var ADV_ENCOUNTERS = [
    {
      id: 'e1', name: 'The Drowned in the Lanes',
      intro: 'Shapes are coming up the water lane out of the fog: people, walking slowly, water running from their sleeves. Around them the fog curls into small grasping knots that drift against the wind toward every light in the village.',
      description: 'Two fog-drowned walk up the water lane toward the Morrow cottage, while four mistlings swarm ahead to snuff torches and harry anyone in the way. Lane about 60 ft. long: muddy, a 4-ft. dike wall on one side (half cover), cottages on the other, a rain barrel that can be tipped to make a 10-ft. square of Difficult Terrain.',
      difficulty: 'Moderate',
      monsters: [{ ref: '', name: 'Mistling', count: 4 }, { ref: '', name: 'Fog-Drowned', count: 2 }],
      npcs: [],
      mapAssetId: '', musicRef: '',
      rewards: 'Odile pays the 50 gp advance (if she has not already); the villagers help the heroes however they can (rope, a guide to the causeway, lamp oil).',
      dmNotes: 'Mistlings treat open flames as targets and use Melt into Mist between attacks. The fog-drowned fight until destroyed; the mistlings scatter when both drowned are down. 800 XP: Moderate for four level 3 characters, Low for level 4.',
      triggers: 'When the village investigation slows down, or when the heroes try to leave for the causeway.',
      chapterId: 'c1', sectionId: 's1-8', autoMode: 'manual',
    },
    {
      id: 'e2', name: 'Lights on the Causeway',
      intro: 'A light bobs ahead, warm and yellow, exactly where the path should be. Then it moves sideways, off the stones, and waits for you to follow. The reeds on either side heave.',
      description: 'Where the causeway dips under 2 ft. of water for 20 ft. (Difficult Terrain), a will-o’-wisp lures the heroes into the Sucking Mire (DC 12 Strength save at the end of a turn there or Restrained), where two giant toads lie submerged. Fog beyond 30 ft. is Heavily Obscured.',
      difficulty: 'Moderate',
      monsters: [{ ref: '', name: "Will-o'-Wisp", count: 1 }, { ref: '', name: 'Giant Toad', count: 2 }],
      npcs: [],
      mapAssetId: '', musicRef: '',
      rewards: 'Inside the larger toad: 18 gp, a Potion of Healing and a fisher’s knife (see What the Toads Swallowed).',
      dmNotes: 'The wisp uses Vanish, Shocks anyone off the stones, uses Consume Life on dying heroes and flees at 10 HP or fewer. The toads have Advantage on their first attacks if unnoticed (passive Perception 13). A swallowed hero escapes only when the toad dies. 850 XP: Moderate for four level 3 characters. If the heroes came by boat, the toads try to overturn it (DC 12 Strength save by the rower).',
      triggers: 'Halfway across the causeway, after A Voice in the Reeds (or on the water, if the heroes take Pell’s boat).',
      chapterId: 'c2', sectionId: 's2-4', autoMode: 'manual',
    },
    {
      id: 'e3', name: 'Wardens of the Yard',
      intro: 'The blue candles flare. From the well, from the reeds, from the shadow of the shed, drowned figures rise and turn toward you. The last of them is only a boy in a fisher’s smock, with something small hanging on a cord at his throat.',
      description: 'Two fog-drowned (one of them Tam Morrow, wearing the carved boat pendant) rise from the well (area 4) and the reed shallows (area 9); two mistlings hang in the fog bank by the shrine (area 10). Rubble at the north breach and the gatehouse gives half cover. Knocking over the shrine candles (an action) removes the mistlings’ Advantage on Stealth.',
      difficulty: 'Low',
      monsters: [{ ref: '', name: 'Fog-Drowned', count: 2 }, { ref: '', name: 'Mistling', count: 2 }],
      npcs: [],
      mapAssetId: 'a-map-wyrmlight', musicRef: '',
      rewards: 'Tam’s pendant (the key to persuading Ilsabet).',
      dmNotes: 'A fog-drowned reduced to 0 Hit Points by a melee attack can be left “sleeping” rather than exhaled (no Drowned Lungs), if a hero wants to spare Tam’s body. 600 XP: Low for four level 3 characters; it leaves room for the climax.',
      triggers: 'When the heroes cross the yard (area 2) or approach the shrine (area 10).',
      chapterId: 'c3', sectionId: 's3-2', autoMode: 'manual',
    },
    {
      id: 'e4', name: 'The Last Breath',
      intro: 'The red stone cracks a little wider. The spiral of fog rises, thickens, takes a shape: a long horned head, a coiling neck, two pale eyes like holes in ice. When it speaks, it speaks in all your dead voices at once: “Little lamplighters. You are too late to put me out.”',
      description: 'The climax in the Hall of the Last Breath (area 9 of the Undercroft). Two ways to win: BIND (turn the lantern gold with a Magic action and a DC 13 Arcana or Religion check, then drop the Breath to 0 Hit Points while it burns gold) or RELEASE (speak the true name Vaelthrys while touching the Fogheart, taking 7 (2d6) Cold damage, in three different rounds). Pillars give half cover; the hall is Lightly Obscured while the lantern burns blue.',
      difficulty: 'High',
      monsters: [{ ref: '', name: 'Breath of Vaelthrys', count: 1 }, { ref: '', name: 'Ilsabet Morrow', count: 1 }, { ref: '', name: 'Mistling', count: 2 }],
      npcs: ['Brother Aldous Fenn'],
      mapAssetId: 'a-map-undercroft', musicRef: '',
      rewards: 'Ending: The Light Rekindled: 200–350 gp from the reeve. Ending: Sent Home: the Ember Lantern and the reeve’s fee. Plus the vault treasure and the milestone level.',
      dmNotes: 'If Ilsabet is persuaded (three DC 13 Persuasion or Insight successes before three failures, or Tam’s pendant), remove her from the initiative and let her fight beside the heroes. Fog Clock at 0: the Breath starts with 20 temporary Hit Points and Ilsabet is unconscious. 1,750 XP with Ilsabet hostile: High for four level 3 characters, between Moderate and High for level 4.',
      triggers: 'When the heroes enter area 9 (from the frost-rune passage or the bone bridge).',
      chapterId: 'c4', sectionId: 's4-6', autoMode: 'manual',
    },
  ];

  var ADV_ASSETS = [
    { id: 'a-npc-odile', type: 'npc', title: 'Reeve Odile Varn', summary: 'The hard-headed reeve of Harrowmere, who hires the heroes.', dmNotes: 'Red herring: letters to a lowland merchant about draining the fen. Innocent; admits it on a DC 12 Persuasion or Intimidation check.', fields: { role: 'Reeve of Harrowmere', appearance: 'Fifties, broad, weathered, oilskin hood, ledger under one arm.', motivation: 'Get the light lit; protect her children and her plans.', voice: 'Numbers and deadlines.' }, images: [], link: { chapterId: 'c1', sectionId: 's1-2' }, ref: { source: 'homebrew', name: 'Reeve Odile Varn' }, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-npc-aldous', type: 'npc', title: 'Brother Aldous Fenn', summary: 'The old keeper of the Wyrmlight, a lamplighter-priest held captive under his own tower.', dmNotes: 'Knows how to turn the lantern gold (Advantage on the check), the frost-rune password and the true name. Begs the heroes to spare Ilsabet.', fields: { role: 'Keeper of the Wyrmlight', appearance: 'Seventy, burn-scarred hands, blue with cold.', motivation: 'Save Ilsabet; relight the beacon.', voice: 'Soft, precise, quotes the founders’ rule.' }, images: [], link: { chapterId: 'c4', sectionId: 's4-3' }, ref: { source: 'homebrew', name: 'Brother Aldous Fenn' }, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-npc-ilsabet', type: 'npc', title: 'Ilsabet Morrow', summary: 'The keeper’s grieving apprentice, nineteen, who wears her drowned twin brother’s coat.', dmNotes: 'Put out the light to bring her brother back. Can be persuaded (three DC 13 successes, or Tam’s pendant). Stat block in Monsters & Spells (CR 2).', fields: { role: 'Apprentice keeper; antagonist', appearance: 'Thin, pale, frost in her dark braid.', motivation: 'Bring Tam home from the fog.', voice: 'Low and fast; “Brother Aldous taught me that.”' }, images: [], link: { chapterId: 'c4', sectionId: 's4-4' }, ref: { source: 'homebrew', name: 'Ilsabet Morrow' }, printable: true, playerVisible: false, origin: 'manual' },
    { id: 'a-handout-letter', type: 'handout', title: 'Ilsabet’s Letter to Tam', summary: LETTER_TO_TAM, dmNotes: 'Hidden clue: the first letters of the twelve lines after the greeting spell I WILL WAKE HER.', fields: {}, images: [], link: { chapterId: 'c1', sectionId: 's1-6' }, ref: null, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-handout-inscription', type: 'handout', title: 'Corran Hale’s Inscription', summary: INSCRIPTION, dmNotes: 'The scratched “…THRYS” is found only by looking under the cradle (Perception DC 12). With “VAEL—” from the chapel: Vaelthrys.', fields: {}, images: [], link: { chapterId: 'c3', sectionId: 's3-6' }, ref: null, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-item-lantern', type: 'item', title: 'Ember Lantern', summary: 'A blackened bronze lantern lit from a dragon’s heart-ember; its light cleaves fog and it can flare to sear and blind.', dmNotes: 'Burning blue, it feeds the Fogheart. Turned gold (Magic action, DC 13 Arcana or Religion), it binds the Breath. The heroes keep it only in Ending: Sent Home.', fields: { rarity: 'Uncommon', attunement: 'Yes', properties: 'Burns without fuel (Bright Light 30 ft., Dim Light 30 ft. more); nonmagical fog can’t exist in its Bright Light and magical fog is suppressed there; 3 charges: Flare (Magic action, 15-ft. Emanation, DC 13 Con save, 2d6 Radiant and Blinded until the end of your next turn; fog creatures have Disadvantage); regains 1d3 charges at dawn; its flame can be turned from gold to blue.' }, images: [], link: { chapterId: 'c4', sectionId: 's4-6' }, ref: { source: 'homebrew', name: 'Ember Lantern' }, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-map-wyrmlight', type: 'map', title: 'The Wyrmlight: Ruined Watchtower and Yard', summary: 'Battle map of the island tower, its yard and the end of the causeway (24 × 18 squares). Available as the FOD Originals map listing of the same name.', dmNotes: 'Used for Wardens of the Yard.', fields: { scale: '1 square = 5 feet (24 × 18 squares, 120 × 90 ft.)', legend: WYRMLIGHT_LEGEND }, images: [], link: { chapterId: 'c3', sectionId: 's3-1' }, ref: null, printable: true, playerVisible: true, origin: 'manual' },
    { id: 'a-map-undercroft', type: 'map', title: 'The Undercroft of the Wyrmlight', summary: 'Keyed map of the crypt beneath the tower, ten areas (32 × 24 squares). Available as the FOD Originals map listing of the same name.', dmNotes: 'Used for Chapter 4 and The Last Breath.', fields: { scale: '1 square = 5 feet (32 × 24 squares, 160 × 120 ft.)', legend: UNDERCROFT_LEGEND }, images: [], link: { chapterId: 'c4', sectionId: 's4-1' }, ref: null, printable: true, playerVisible: false, origin: 'manual' },
    { id: 'a-mon-mistling', type: 'monster', title: 'Mistling', summary: 'A small knot of living, malicious fog.', dmNotes: 'Snuffs lights, hides in the fog, Chilling Touch stops Reactions.', fields: { creatures: 'Mistling (CR 1/2, 100 XP)', tactics: 'Targets open flames and spellcasters; Melt into Mist between attacks.' }, images: [], link: null, ref: { source: 'homebrew', name: 'Mistling' }, printable: true, playerVisible: false, origin: 'manual' },
    { id: 'a-mon-drowned', type: 'monster', title: 'Fog-Drowned', summary: 'A drowned corpse walked back to shore by the fog.', dmNotes: 'Grapples with two Slams; bursts into freezing fog when destroyed.', fields: { creatures: 'Fog-Drowned (CR 1, 200 XP)', tactics: 'Walks toward places it knew in life; drags grappled victims toward water.' }, images: [], link: null, ref: { source: 'homebrew', name: 'Fog-Drowned' }, printable: true, playerVisible: false, origin: 'manual' },
    { id: 'a-mon-breath', type: 'monster', title: 'Breath of Vaelthrys', summary: 'The last breath of a slain fog dragon, risen from her buried heart-ember.', dmNotes: 'Bound to the Fogheart; reforms while the lantern burns blue.', fields: { creatures: 'Breath of Vaelthrys (CR 4, 1,100 XP)', difficulty: 'High', tactics: 'Breath weapon on groups, Voice of the Drowned on whoever holds the lantern or touches the heart, Frost Claw (reach 10 ft.) near the altar.' }, images: [], link: { chapterId: 'c4', sectionId: 's4-6' }, ref: { source: 'homebrew', name: 'Breath of Vaelthrys' }, printable: true, playerVisible: false, origin: 'manual' },
    { id: 'a-loc-harrowmere', type: 'location', title: 'Harrowmere', summary: 'A fen village of dikes, reed roofs and peat smoke on the shore of a mere where a dragon died two hundred years ago.', dmNotes: 'About 300 people. Key places: the reeve’s hall, the Drowned Bell inn, the Morrow house by the water, the Lamplighters’ Chapel.', fields: { features: 'Dike walls; water lanes; the Drowned Bell inn with its silenced ship’s bell; the Lamplighters’ Chapel and its mural; the causeway and Old Pell’s ferry out to the Wyrmlight.' }, images: [], link: { chapterId: 'c1', sectionId: null }, ref: null, printable: true, playerVisible: true, origin: 'manual' },
  ];

  var ADV_NOTES = 'ADVENTURE OVERVIEW\n' +
    'The Last Light of Harrowmere is a one-shot for four characters of level 3 or 4, playable in about three to four hours. The heroes investigate a fog-bound fen village, cross a drowned causeway, fight their way into a ruined beacon tower and descend into the crypt beneath it, where they must decide the fate of a dead dragon.\n\n' +
    'BACKGROUND\n' +
    'Two hundred years ago the pale dragon Vaelthrys, whose breath was a freezing fog, made the mere her lair. The lamplighter-priest Corran Hale and the founders of Harrowmere killed her on the ice, but as she died she breathed out her last: a fog that never lifted, in which the drowned did not rest. Hale cut out her heart-ember (the Fogheart) and buried it in a crypt beneath a tower on the island where she fell. Atop the tower he set the Ember Lantern, lit from the heart itself. While its gold flame burns above, the fog stays on the mere and the dragon sleeps.\n\n' +
    'WHAT IS REALLY HAPPENING\n' +
    'Brother Aldous Fenn, the last keeper, took in an apprentice: Ilsabet Morrow. Her twin brother Tam drowned last winter and was never found. This autumn Ilsabet began to hear Tam’s voice in the fog. She came to believe that “the Pale Mother” keeps the drowned in her breath, and that if the dragon woke she would give Tam back. Three nights ago she drugged Aldous with nightroot tea, took the Ember Lantern from the beacon and turned its flame blue, which feeds the Fogheart instead of binding it. She locked Aldous in the crypt’s cells and has been chanting over the heart ever since. At dawn the Breath of Vaelthrys will rise fully, and the fog will roll over Harrowmere. The voice Ilsabet hears is not Tam; it is the Breath, wearing his memory.\n\n' +
    'THE FOG\n' +
    'While the Wyrmlight is dark, the fog is magical. Within 30 feet of a creature it is Lightly Obscured; beyond 30 feet, Heavily Obscured. Ordinary light does not cut through it. The Ember Lantern burning gold does.\n\n' +
    'THE FOG CLOCK\n' +
    'When the heroes leave Harrowmere they have 3 marks before dawn. They lose 1 mark if they get lost on the causeway and 1 mark for each short rest. If at least 1 mark remains when they enter the Hall of the Last Breath, the Breath is only beginning to form and Ilsabet can be reached. At 0 marks, the Breath has risen (20 temporary Hit Points) and Ilsabet lies unconscious at the altar.\n\n' +
    'RUNNING THE MYSTERY\n' +
    'Three questions drive the first half. Who put out the light? Where is the keeper? How can the fog be stopped?\n' +
    '• Old Pell (the Drowned Bell): Ilsabet went to the island the night the light went out, paying with keeper’s silver.\n' +
    '• The Morrow house: Ilsabet’s grief, her drawings of the sleeping dragon, notes on “the turning of the lamp,” and the Letter to Tam (acrostic: I WILL WAKE HER).\n' +
    '• The Lamplighters’ Chapel: the founders’ legend and the first half of the true name, VAEL—.\n' +
    '• A Voice in the Reeds (causeway): the fog speaks with the voices of the dead and gets them wrong.\n' +
    '• Tam’s pendant (the yard): proof that the fog wears the dead; the key to reaching Ilsabet.\n' +
    '• The keeper’s shed: nightroot tea; the founders’ book, “Gold binds. Blue feeds.”\n' +
    '• The beacon: Corran Hale’s inscription and the second half of the name, …THRYS.\n' +
    'Red herring: Reeve Odile Varn’s letters about draining the fen. She is innocent.\n\n' +
    'THE CHOICE\n' +
    'In the climax the heroes can bind the Breath again (turn the lantern gold and beat the Breath down; the beacon is relit and the old order continues) or send the dragon home (speak her true name over the Fogheart; the fog ends forever, the drowned rest and the heroes keep the Ember Lantern, but Harrowmere will change). Ilsabet can be fought or redeemed. Neither ending is wrong; let the players argue it out.\n\n' +
    'ENCOUNTERS AT A GLANCE (2024 rules XP budgets, four characters)\n' +
    '1. The Drowned in the Lanes: 4 Mistlings, 2 Fog-Drowned (800 XP, Moderate at level 3).\n' +
    '2. Lights on the Causeway: 1 Will-o’-Wisp, 2 Giant Toads (850 XP, Moderate at level 3).\n' +
    '3. Wardens of the Yard: 2 Fog-Drowned, 2 Mistlings (600 XP, Low at level 3).\n' +
    '4. The Last Breath: Breath of Vaelthrys, Ilsabet Morrow, 2 Mistlings (1,750 XP, High at level 3).\n\n' +
    'SCALING\n' +
    '• Level 4 party: add 2 Mistlings to encounters 1 and 3, a third Giant Toad to encounter 2, and give the Breath of Vaelthrys maximum Hit Points (130) or 2 more Mistlings.\n' +
    '• Three heroes: remove 1 Fog-Drowned from encounter 1, 1 Giant Toad from encounter 2 and both Mistlings from encounter 4; Ilsabet starts the climax already wavering (she needs only two successes).\n' +
    '• Five heroes: add 2 Mistlings to every encounter and give the Breath 20 extra Hit Points.\n\n' +
    'NEW RULES CONTENT\n' +
    'The creatures (Mistling, Fog-Drowned, Breath of Vaelthrys), Ilsabet Morrow’s stat block, the NPCs and the Ember Lantern are added to your Homebrew with this adventure, so the encounters start Combat with the right stat blocks.';

  list.push({
    id: 'fod-last-light-of-harrowmere',
    type: 'adventure',
    title: 'The Last Light of Harrowmere',
    summary: 'A one-shot for four level 3–4 heroes: the beacon that holds back a dead dragon’s fog has gone dark, and the drowned are walking out of the mere.',
    description: 'For two hundred years the Wyrmlight has burned on its island in the mere, and for two hundred years the fog of Harrowmere has stayed where it belongs. Three nights ago the beacon went dark. The fog came in over the reeds and has not lifted, the keeper is missing, and the drowned are walking the lanes.\n\nThe Last Light of Harrowmere is a complete one-shot for four characters of level 3–4, playable in about three to four hours. A short village investigation leads across a drowned causeway to a ruined beacon tower and down into the crypt beneath it, where the heroes must decide whether to bind a dead dragon’s breath again or set it free.\n\nIncluded: four chapters with read-aloud text and DM notes, four ready-to-run encounters that start Combat, three NPCs, two player handouts, the Ember Lantern (a new magic item) and three new creatures: the Mistling, the Fog-Drowned and the Breath of Vaelthrys. The Wyrmlight battle map and the Undercroft crypt map from FOD Originals are drawn for this adventure.',
    levelMin: 3, levelMax: 4,
    tags: ['one-shot', 'mystery', 'undead', 'dragon', 'fog', 'choice'],
    image: 'Assets/Pictures/originals/fod-last-light-of-harrowmere.webp',
    imageAlt: 'An island beacon tower on a misty mere at night, its great lamp dark, a lakeside village with a few warm windows, and the silhouettes of drowned figures walking out of the water through the fog.',
    entries: [MISTLING, FOG_DROWNED, BREATH, ILSABET, ODILE, ALDOUS, EMBER_LANTERN],
    adventure: {
      title: 'The Last Light of Harrowmere',
      description: 'The beacon that holds back a dead dragon’s fog has gone dark, the keeper is missing and the drowned are walking. A one-shot of grief, fog and a choice: bind the dragon’s breath again, or speak her name and send her home.',
      genre: 'One-shot',
      theme: 'Grief, fog and a dead dragon’s last breath',
      levelMin: 3, levelMax: 4,
      playtime: '3–4 hours',
      notes: ADV_NOTES,
      content: {
        schema: 1,
        chapters: [CH1, CH2, CH3, CH4],
        assets: ADV_ASSETS,
        encounters: ADV_ENCOUNTERS,
      },
    },
  });

  // ---------------------------------------------------------------------------
  // 2. Encounter (combat): Toll of the Grey Bridge (four level 4 characters)
  // ---------------------------------------------------------------------------
  var FOG_DRAKE = {
    kind: 'monster',
    name: 'Fog Drake',
    summary: 'A wingless-looking, cloud-grey lesser dragon that hunts by blindsight inside the fog it breathes.',
    data: {
      description: 'Fog drakes are lesser cousins of the great fog dragons: horse-sized, lean, with membranous wings folded so tight along their flanks that they seem to have none. They nest in gorges and fens where mist lies thick, and they breathe more of it, a freezing cloud that blinds prey before the drake strikes from inside it.\n\nA fog drake can be captured young and trained with cruelty, but never tamed; it will turn on its keepers the moment its chain slackens.',
      size: 'Large', type: 'Dragon', typeTags: '', alignment: 'Unaligned',
      ac: 14, acNote: 'natural armor', hitDice: 10, hpOverride: null, speed: '30 ft., Fly 40 ft.',
      abilities: { str: 16, dex: 12, con: 16, int: 4, wis: 12, cha: 6 },
      saves: [], skills: { perception: 1, stealth: 1 }, initiativeProf: 0,
      vulnerabilities: '', resistances: 'Cold', immunities: '', gear: '',
      senses: 'Blindsight 30 ft., Darkvision 60 ft.', languages: 'Understands Draconic but can’t speak',
      cr: '3', legendaryUses: 3,
      traits: [
        { name: 'Fog Sight', mode: 'text', text: 'The drake sees normally through fog, mist and smoke, including magical fog. It has Advantage on Dexterity (Stealth) checks made while in fog.' },
      ],
      actions: [
        { name: 'Multiattack', mode: 'text', text: 'The drake makes one Bite attack and one Claw attack.' },
        { name: 'Bite', mode: 'attack', attackType: 'melee', ability: 'str', reach: 5, dice: 2, die: 8, damageType: 'Piercing' },
        { name: 'Claw', mode: 'attack', attackType: 'melee', ability: 'str', reach: 5, dice: 1, die: 8, damageType: 'Slashing' },
        { name: 'Fog Breath (Recharge 5–6)', mode: 'save', save: 'con', dcAbility: 'con', targets: 'each creature in a 15-foot Cone', dice: 4, die: 8, damageType: 'Cold', failure: '', success: 'Half damage only.', text: 'Freezing fog fills the Cone, which is Heavily Obscured until the start of the drake’s next turn.' },
      ],
      bonusActions: [], reactions: [], legendaryActions: [],
    },
  };

  list.push({
    id: 'fod-toll-of-the-grey-bridge',
    type: 'encounter',
    title: 'Toll of the Grey Bridge',
    summary: 'A fog-bound bridge held by bandits and their chained fog drake: a terrain-rich fight for four level 4 heroes, with morale, scaling and a drake that can be turned loose.',
    description: 'The Grey Bridge spans a gorge where the river runs forty feet below in a permanent cloud of mist. Captain Mercy Callan and her band have taken the old toll house, blocked the road with a wagon and chained a captured fog drake to the winch. Travellers pay double or go over the parapet.\n\nToll of the Grey Bridge is a ready-to-run combat encounter for four characters of level 4 (Moderate, 1,450 XP), with full terrain, enemy tactics, morale rules, scaling for three to six players and for level 5, and treasure. Captain and bandits use the 5e 2024 rules stat blocks; the new Fog Drake stat block is added to your Homebrew.\n\nThe drake is a weapon the bandits barely control. Clever heroes can cut it loose, and when they do, it remembers who held the chain.',
    levelMin: 4, levelMax: 5,
    tags: ['combat', 'bandits', 'dragon', 'bridge', 'fog'],
    image: 'Assets/Pictures/originals/fod-toll-of-the-grey-bridge.webp',
    imageAlt: 'A long stone bridge over a gorge shrouded in fog, a barricade of carts held by bandits, and a chained grey drake exhaling mist beside them.',
    entries: [
      {
        kind: 'other',
        name: 'Encounter: Toll of the Grey Bridge',
        summary: 'Bandits, a toll house and a chained fog drake hold a misty gorge bridge. Combat for four level 4 characters (Moderate, 1,450 XP).',
        data: {
          category: 'Other',
          description: '**Party:** four characters of level 4. **Difficulty:** Moderate (1,450 XP; the 2024 budget is 1,500).\n**Enemies:** Captain Mercy Callan (Bandit Captain), 4 Bandits, 2 Scouts, 1 Fog Drake (Homebrew).\n\n**Read aloud.** The road narrows to a stone bridge over a gorge so full of mist that the far end is only a shadow. A wagon has been dragged sideways across the middle of the span. On the near bank a squat toll house leans against the cliff, a winch and a heavy chain beside its door, and the chain runs taut into the fog under the bridge. A woman in a long coat strolls out, pistol on her hip. “Toll’s gone up,” she says. “Ten gold a head. The beast eats the ones who argue.”\n\n**The battlefield** (sketch it on a grid, about 16 × 12 squares).\n• **The bridge:** 15 ft. wide and 60 ft. long, with a waist-high parapet (half cover). One 10-ft. section of parapet on the downstream side has fallen away. A creature shoved off the bridge falls 40 ft. into the river (4d6 Bludgeoning damage, halved by a DC 12 Dexterity save as it hits deep water; climbing back up takes a DC 15 Strength (Athletics) check or a rope).\n• **The wagon:** turned across the bridge’s middle, leaving a 5-ft. gap at one end. Three-quarters cover behind it; climbing over is Difficult Terrain. Two bandits hold it.\n• **The toll house:** stone, one room, a door and two shuttered windows (three-quarters cover for anyone shooting out). The toll chest is inside.\n• **The winch:** beside the toll house door. The drake’s chain is 40 ft. long and runs from the winch to an iron collar. As an action, a creature at the winch can release the chain (freeing the drake) or crank it in 10 ft. (pulling the drake back).\n• **The far bank:** rocks and scrub 30 ft. beyond the bridge’s end, where the two scouts lie hidden with longbows (half cover; they have taken the Hide action before the fight).\n• **The gorge fog:** below the bridge deck the gorge is Heavily Obscured. The drake waits there, clinging to the arch (it can climb out onto the bridge or fly up anywhere along the downstream side).\n\n**Tactics.**\n• **Round 1:** Callan opens with her pistol on the most heavily armored hero and shouts for the drake. The drake climbs up through the broken parapet and uses Fog Breath on the largest group; its fog makes the bandits’ crossbow fire harder for everyone. The scouts shoot from the far bank.\n• **Bandits:** fight from the wagon and fall back toward the toll house if the heroes break through. They gang up on anyone who reaches the winch.\n• **Callan:** stays near the winch. If the drake is pulled out of reach or seems to be losing, she releases the chain as an action (“Go on, then. Eat.”), not realising that a free drake attacks the nearest creature, bandit or not.\n• **The drake:** while chained, it fights within 40 ft. of the winch. Freed, it attacks the nearest creature each turn and flies off into the gorge when reduced to half its Hit Points.\n\n**Morale.** When Callan is reduced to half her Hit Points or the drake is freed or killed, the bandits must each succeed on a DC 10 Wisdom saving throw or flee across the bridge. Callan surrenders at 10 Hit Points or fewer and offers information to save her neck. The scouts slip away if both are wounded.\n\n**Turning the drake.** A hero can reach the drake’s collar (it must be grappled, Restrained or willing) and spend an action to open it with a DC 14 Dexterity check using Thieves’ Tools or a DC 16 Strength check. A hero who instead speaks Draconic or makes a DC 14 Wisdom (Animal Handling) check while the drake is free can convince it that its tormentors are the bandits: it turns on Callan for one round, then flies away.\n\n**Scaling.**\n• **3 players:** remove both scouts and two bandits (1,200 XP).\n• **5 players:** add 2 scouts and 2 bandits (1,700 XP).\n• **6 players:** add a second Bandit Captain (Callan’s lieutenant, Ash) and 2 scouts (2,100 XP).\n• **Level 5 party of four:** give the drake maximum Hit Points (130) and add a second fog drake on its own chain and a second Bandit Captain (about 2,600 XP).\n\n**Treasure.** The toll chest (locked, DC 12 Thieves’ Tools; the key is on Callan) holds 85 gp, 210 sp and a Potion of Healing. Callan carries a powder horn carved from a dragon’s tooth (25 gp) and the chain key. The drake’s silvered collar is worth 50 gp. A ledger in the toll house lists every traveller robbed this month, among them a merchant’s heir now held for ransom in a nearby village: a ready-made next adventure.\n\n**Using it with FOD Originals.** This encounter makes a good follow-up to The Last Light of Harrowmere (Ending: Sent Home), on the road the lifted fog has revealed.',
        },
      },
      FOG_DRAKE,
    ],
    adventure: null,
  });

  // ---------------------------------------------------------------------------
  // 3. Encounter (social, puzzle and combat): The Drowned Choir (levels 4–5)
  // ---------------------------------------------------------------------------
  list.push({
    id: 'fod-the-drowned-choir',
    type: 'encounter',
    title: 'The Drowned Choir',
    summary: 'In a flooded chapel, a choir of drowned spirits must be soothed and four bells rung in the right order before the choirmaster’s patience runs out.',
    description: 'The chapel of Saint Ysolde stood on the shore until the sea took the headland. Now its nave is half full of black water, its four bells hang silent over the flood, and the choir that drowned at evensong still sings, waiting for someone to finish the dirge that would let them rest.\n\nThe Drowned Choir is a hybrid encounter for four characters of level 4–5: part conversation, part bell-ringing puzzle, and a fight with a ghost and its shadows if the heroes run out of patience. The clues are given out by spirits who each want something, so every player has something to do.\n\nIt uses only 5e 2024 rules monsters (Ghost, Shadow) and drops into any coastal or fog-bound campaign.',
    levelMin: 4, levelMax: 5,
    tags: ['social', 'puzzle', 'undead', 'ghost', 'hybrid'],
    image: 'Assets/Pictures/originals/fod-the-drowned-choir.webp',
    imageAlt: 'Interior of a half-flooded stone chapel lit by candles, translucent drowned spirits in choir robes standing in the water, four bronze bells hanging above the altar.',
    entries: [
      {
        kind: 'other',
        name: 'Encounter: The Drowned Choir',
        summary: 'Soothe three drowned choristers, solve the bell order and calm Choirmaster Anselm, or fight him and his shadows. Hybrid encounter for levels 4–5.',
        data: {
          category: 'Other',
          description: '**Party:** four characters of level 4–5. **Difficulty if it comes to blows:** Ghost (1,100 XP) plus up to 3 Shadows (100 XP each): Moderate for level 4, Low for level 5.\n\n**Read aloud.** The chapel door opens onto water. The nave is flooded to the height of the pews, black and still, and the air is so cold your breath hangs. High above, four bronze bells hang from a beam, each cast with a picture: a gull, an anchor, a lantern and a crown. Then the singing begins: thin voices, out of tune, coming from everywhere and nowhere. A figure in a sodden choir robe rises from the water before the altar and lifts its hands as if to conduct. “You are late,” it says. “Evensong began a hundred years ago.”\n\n**Setup.** The nave is 30 ft. wide and 60 ft. long. Water 4 ft. deep fills it (Difficult Terrain for Medium creatures; Small creatures must swim). The tops of the pews form a broken walkway (DC 10 Dexterity (Acrobatics) to move along it at full speed). The altar dais at the east end is dry. The bells hang 20 ft. up; their ropes rotted away long ago. A bell can be rung by climbing the wall (DC 12 Strength (Athletics)) and striking it, by hitting it with a thrown or ranged weapon or a spell attack (AC 10), or with _Mage Hand_ and similar magic. **Any hit rings the bell, right or wrong.**\n\n**The Choirmaster.** Brother Anselm Coyle (a Ghost) drowned with his choir when the headland fell during evensong; the dirge was never finished, and none of them can rest until the four bells close it in the right order. He is proud, wounded and very tired. He will not simply tell the heroes the order: “A dirge is learned, not given.”\n\n**Patience.** Track the choir’s Patience, starting at 3.\n• Each wrong bell, or each time a hero insults the choir, steals from the chapel or attacks a spirit: Patience −1, and a Shadow rises from the water beside the hero responsible (it attacks on its next turn; roll initiative for it).\n• Each spirit soothed (see below): Patience +1 (maximum 5).\n• At Patience 0, Anselm loses himself: he uses Horrific Visage and the fight begins. Shadows already risen join him.\n\n**The three choristers** each know one verse of the dirge and will sing it only for something they want. Each is a faint shape in the water, harmless unless angered.\n• **Little Wren** (a choirboy, eight): frightened of the dark. He wants a light kept burning near him while he sings. A torch, _Light_ or _Dancing Lights_ works; a DC 12 Charisma (Performance) lullaby also works. **Verse:** “The gull is first to greet the tide.”\n• **Sister Odette** (an old soprano): ashamed that she was singing flat when the sea came in. She wants to hear that it does not matter. DC 13 Charisma (Persuasion) or Wisdom (Insight) to find the right words; Advantage if a hero sings with her. **Verse:** “No lantern burns until the anchor holds.”\n• **Brother Tobin** (a bass): angry; he wants to know who let the headland fall. A DC 13 Intelligence (History or Investigation) check of the chapel (cracked foundations, a mason’s mark, an abbot’s warning carved by the door) shows that the abbot was told and did nothing. Telling Tobin the truth soothes him. **Verse:** carved on the altar rail, he says, “if you would only look.”\n• **The altar rail** (DC 10 Wisdom (Perception) once Tobin points to it, or DC 15 without his help): “The crown rings only when the rest are still.”\n\n**The solution.** Gull, Anchor, Lantern, Crown. (Gull first; Crown last; Anchor before Lantern.) Players who solve it from fewer verses deserve the satisfaction; let them try at any time.\n\n**Success.** When the fourth bell rings in the right order, the choir sings the dirge through, in tune for the first time in a century. Anselm conducts to the end, bows to the heroes and fades with his choir; the water in the nave slowly drains away over the next hour. Every hero gains Heroic Inspiration. Under the dry altar the heroes find the chapel’s plate, hidden from the sea: a silver chalice (75 gp), two silver candlesticks (25 gp each), 60 gp in offerings and a Potion of Resistance (Cold).\n\n**Failure (Patience 0).** Anselm attacks with the shadows that have risen. He uses Horrific Visage first, then Withering Touch on whoever rang the last bell; he uses Possession on a hero standing on the pews to walk them into deep water. The fight ends at once if the bells are rung correctly during it: the dirge plays, Anselm stops mid-strike and the encounter ends as a success (without the Heroic Inspiration). If Anselm is destroyed instead, he re-forms in 1d4 days, and the choir will never rest unless someone returns to finish the dirge.\n\n**Running it.** Let players split up: one talks to Wren, another climbs, a third searches the foundations. Keep the voices distinct (Wren whispers, Odette trills, Tobin rumbles). If the table is stuck, have Anselm hum the first two notes of the dirge and point, very slightly, at the gull.\n\n**Scaling.** For level 3 parties, use a Specter instead of the Ghost for Anselm (he still talks, at a whisper) and start Patience at 4. For level 6 or more, every wrong bell raises two Shadows.',
        },
      },
    ],
    adventure: null,
  });

  // ---------------------------------------------------------------------------
  // 4. Map: The Wyrmlight, Ruined Watchtower and Yard (battle map)
  // ---------------------------------------------------------------------------
  list.push({
    id: 'fod-map-wyrmlight-tower-yard',
    type: 'map',
    title: 'The Wyrmlight: Ruined Watchtower and Yard',
    summary: 'A gridded battle map of a ruined round watchtower inside a broken curtain wall on a fog-bound island, with causeway, yard, well, shed, shrine and dock.',
    description: 'A top-down battle map, 24 by 18 squares at 5 feet per square: a ruined beacon tower and its walled yard on an island in a misty mere. The causeway crosses a gap of missing stones to a broken gate; inside lie a well, a roofless keeper’s shed, a blue-candled shrine and the round tower itself, its north-east side collapsed and a spiral stair leading up to the beacon and down into the crypt.\n\nTen numbered areas, with the full key, terrain rules and suggested encounters added to your Homebrew. Rubble, reeds, water and drifting fog give every fight cover and choices.\n\nDrawn for The Last Light of Harrowmere, but just as good for any ruined watchtower, smugglers’ lighthouse or haunted island in your own campaign.',
    levelMin: null, levelMax: null,
    tags: ['battle map', 'tower', 'ruins', 'island', 'fog'],
    image: 'Assets/Pictures/originals/wyrmlight-tower-yard.svg',
    imageAlt: 'Top-down parchment battle map on a 5-foot grid: a causeway enters from the west to a broken gate in a square curtain wall; inside are a well, a roofless shed, a ring-of-stones shrine and a large ruined round tower with a spiral stair; a plank dock runs south into the mere.',
    entries: [
      {
        kind: 'other',
        name: 'Map: The Wyrmlight, Ruined Watchtower and Yard',
        summary: 'Battle map key: 24 × 18 squares (1 square = 5 feet), ten areas, terrain rules and suggested encounters.',
        data: {
          category: 'Lore',
          description: '**Scale:** 1 square = 5 feet. The map is 24 × 18 squares (120 × 90 feet). North is up.\n\n**Key**\n' + WYRMLIGHT_LEGEND + '\n\n**Terrain at a glance.** Rubble (areas 3, 5, 6) and reeds (area 9) are Difficult Terrain. Water in the mere is 5 ft. deep (swim). Fog banks drawn on the map are Lightly Obscured. The curtain wall is 10 ft. high and 2–3 ft. thick (DC 15 Strength (Athletics) to climb).\n\n**Suggested uses**\n• **Wardens of the yard:** drowned guardians rise from the well and reeds while fog creatures hover by the shrine (used in The Last Light of Harrowmere).\n• **Siege of the light:** the heroes hold the tower (arrow slits, one door, a collapsed wall to plug) against waves of attackers coming over the causeway and the breach.\n• **Smugglers’ landing:** a crew unloads at the dock at night while lookouts watch from the gatehouse; the heroes come through the reeds.\n• **Race to the stair:** something must reach the beacon before the enemy does. Fight across the yard, then up 60 ft. of spiral stair (one creature per step).',
        },
      },
    ],
    adventure: null,
  });

  // ---------------------------------------------------------------------------
  // 5. Map: The Undercroft of the Wyrmlight (keyed crypt)
  // ---------------------------------------------------------------------------
  list.push({
    id: 'fod-map-wyrmlight-undercroft',
    type: 'map',
    title: 'The Undercroft of the Wyrmlight',
    summary: 'A keyed crypt map with ten areas: founders’ tombs, a flooded ossuary, a locked vault, a rune-trapped passage, cells, a bone bridge and a ritual hall.',
    description: 'A top-down crypt map, 32 by 24 squares at 5 feet per square, with ten numbered areas. A spiral stair descends into a hall of founders’ tombs; from there the paths split toward a flooded ossuary and drowned cells, a locked vault, a small chapel and a frost-rune passage, all converging on a round ritual hall with a rune circle and altar. A secret door leads to a half-flooded tunnel out to open water.\n\nThe full key, with traps, doors, water depths and suggested encounters, is added to your Homebrew.\n\nDrawn as the crypt beneath the tower in The Last Light of Harrowmere, it works as any temple undercroft, lich’s sanctum or smugglers’ crypt.',
    levelMin: null, levelMax: null,
    tags: ['dungeon map', 'crypt', 'keyed', 'trap', 'undead'],
    image: 'Assets/Pictures/originals/wyrmlight-undercroft.svg',
    imageAlt: 'Top-down parchment dungeon map on a 5-foot grid with ten numbered rooms: a spiral stair, a pillared hall of sarcophagi, a flooded ossuary, a locked vault, a rune-trapped corridor, a chapel, barred cells, a bone bridge over an underground stream, a round ritual hall and a flooded tunnel.',
    entries: [
      {
        kind: 'other',
        name: 'Map: The Undercroft of the Wyrmlight',
        summary: 'Crypt map key: 32 × 24 squares (1 square = 5 feet), ten areas with traps, doors, water and suggested encounters.',
        data: {
          category: 'Lore',
          description: '**Scale:** 1 square = 5 feet. The map is 32 × 24 squares (160 × 120 feet). North is up. Ceilings are 10 ft. high in corridors, 15 ft. in rooms and 30 ft. in area 9.\n\n**Key**\n' + UNDERCROFT_LEGEND + '\n\n**Doors.** Wooden doors are unlocked unless noted. The vault door (area 4) is iron and locked. The secret door (area 9 to 10) is found with DC 14 Wisdom (Perception) and opens by pressing a loose stone.\n\n**Routes.** Main route: 1 → 2 → 5 → 9. Back route: 1 → 3 → 7 → 8 → 9. Side rooms: 4 (from 2) and 6 (from 5). Escape: 9 → 10.\n\n**Suggested uses**\n• **Rescue and ritual:** a prisoner in the cells (7) and a ritual under way in the hall (9); the heroes must choose which to reach first (used in The Last Light of Harrowmere).\n• **Tomb robbers:** a rival party has already opened the vault (4) and triggered the runes; the heroes follow their trail and find what they woke in the sarcophagi (2).\n• **The flooded crypt:** water rises one area per ten minutes from the sump (8, 10), forcing a race to the stair.\n• **Monster suggestions:** Skeletons and a Wight in the founders’ hall, Swarms of Rats in the ossuary, a Gelatinous Cube in the frost-rune passage, a Ghost or a custom boss in area 9.',
        },
      },
    ],
    adventure: null,
  });

  // ---------------------------------------------------------------------------
  // 6. Handout: A Letter Sealed in Grey Wax (hidden message)
  // ---------------------------------------------------------------------------
  list.push({
    id: 'fod-handout-letter-grey-wax',
    type: 'handout',
    title: 'A Letter Sealed in Grey Wax',
    summary: 'A missing cartographer’s last letter to his sister, with a hidden message in its odd capitals and a postscript that appears only over a flame.',
    description: 'A ready-to-hand-out letter from Edric Vane, a cartographer surveying a fog-bound coast, to his sister Maren. It reads as a homesick note full of weather and small complaints, but Edric knew his letters were being read: odd capital letters spell out where he hid his map, and a postscript in invisible ink names who to fear.\n\nThe exact player text and the DM notes (the solution, the hidden postscript and three ways to use it as a hook) are added to your Homebrew. It pairs with the FOD Originals handout Proclamation of the Fog Curfew, set in the same town.',
    levelMin: null, levelMax: null,
    tags: ['handout', 'letter', 'hook', 'mystery', 'secret'],
    image: 'Assets/Pictures/originals/fod-handout-letter-grey-wax.webp',
    imageAlt: 'Still life: an old folded letter sealed with grey wax on a writing desk beside a candle and a quill, the paper aged and stained; the writing is blurred and unreadable.',
    entries: [
      {
        kind: 'other',
        name: 'Handout: A Letter Sealed in Grey Wax',
        summary: 'A cartographer’s letter with a hidden message (MY MAP LIES UNDER THE THIRD BELL) and an invisible-ink postscript.',
        data: {
          category: 'Lore',
          description: 'Saltmourn, the ninth day of Greymonth\n\nDearest Maren,\n\nThe fog has not lifted in eleven days. They tell me it is like this every autumn on the Greywater coast, but the old men at the harbour say otherwise when they think I cannot hear. I miss our kitchen, and I miss your terrible bread. My lodgings are damp and the landlady counts my candles.\n\nThe survey goes slowly. I have charted the coast as far as the drowned chapel, and the work would be pleasant if the fog allowed more than an hour of good light a day. I have made My notes as neat as I can, and the Map is nearly finished. It Lies on my table each night under a stone so the draught will not take it.\n\nThe town is stranger than I expected. People here do not go out after dark, and nobody will tell me Under whose orders. The harbour council posts new rules every week. The harbourmaster drinks with me, though, and The fishermen are kind. When the Third bell rings at dusk, every door in the street closes at once, like eyelids.\n\nDo you remember how Father used to read our letters aloud at supper, and we would hide jokes in them only we could find? I find myself thinking of that a great deal. Write to me of home. Tell me the plum tree survived. Do not come here. The Bell is ringing again as I write, and I must stop.\n\nYour loving brother,\nEdric\n\nP.S. Warm this by the fire if the ink has run; the paper here drinks it.\n\n\nDM notes: The hidden message is in the words capitalised for no reason, read in order: My, Map, Lies, Under, The, Third, Bell, spelling MY MAP LIES UNDER THE THIRD BELL. Edric hid his finished map (which shows a sea-cave and a smugglers’ route the Council wants kept secret) inside the third bell of the chapel tower in Saltmourn, the one that rings at dusk. A hero who reads the letter closely notices the odd capitals with a DC 13 Intelligence (Investigation) check; the reference to Father hiding jokes in letters is the nudge.\nThe postscript is literal: held over a flame, a second line appears in lemon-juice ink: “They read everything. Trust no one who wears a grey ribbon.” The grey ribbon is the badge of the Council’s night wardens.\nEdric has been missing for nine days. Use the letter as a hook (Maren hires the heroes to find him), as a clue found in his empty lodgings, or as the reason the Council wants the heroes gone. He is alive, hiding in the drowned chapel; see the FOD Originals encounter The Drowned Choir for a ready location.',
        },
      },
    ],
    adventure: null,
  });

  // ---------------------------------------------------------------------------
  // 7. Handout: Proclamation of the Fog Curfew (wanted notice)
  // ---------------------------------------------------------------------------
  list.push({
    id: 'fod-handout-fog-curfew',
    type: 'handout',
    title: 'Proclamation of the Fog Curfew',
    summary: 'A town council’s public notice: curfew in the fog, bounties on the walking drowned and a reward for the capture of the fog-witch called the Grey Widow.',
    description: 'A ready-to-hand-out proclamation nailed to every door in a fog-bound harbour town: rules for the curfew, bounties for those who bring in the walking drowned, and a reward for a woman the Council calls the Grey Widow.\n\nIt gives the players a job and a target in a single page. The DM notes reveal who the Grey Widow really is, what the Council is hiding and how the bounties can go wrong. The exact player text is added to your Homebrew.\n\nSet in the same town as the FOD Originals handout A Letter Sealed in Grey Wax; use them together or apart.',
    levelMin: null, levelMax: null,
    tags: ['handout', 'proclamation', 'wanted', 'hook', 'fog'],
    image: 'Assets/Pictures/originals/fod-handout-fog-curfew.webp',
    imageAlt: 'A weathered public notice nailed to a wooden post in a foggy harbour town street at dusk, lantern light, a shadowy guard patrolling; the notice’s writing is blurred and unreadable.',
    entries: [
      {
        kind: 'other',
        name: 'Handout: Proclamation of the Fog Curfew',
        summary: 'Curfew rules, bounties on fog-drowned, and a wanted notice for the Grey Widow. With DM notes on who she really is.',
        data: {
          category: 'Lore',
          description: 'BY ORDER OF THE HARBOUR COUNCIL OF SALTMOURN\nPROCLAMATION OF THE FOG CURFEW\n\nLet it be known to all residents, travellers and sailors within the town and harbour of Saltmourn:\n\nI. From the third bell at dusk until the first bell at dawn, no person shall walk abroad while the fog lies upon the town. Doors shall be barred and shutters closed.\n\nII. Lights shall be kept burning in every window facing the water. The Council will provide oil to any household that cannot afford it.\n\nIII. No person shall answer, follow or open a door to any voice heard in the fog, however familiar it may seem. The dead do not call. Remember this.\n\nIV. The night wardens, wearing the grey ribbon, are empowered to detain any person found abroad after the third bell.\n\nBOUNTIES\nFor every walking drowned put down and delivered to the chapel for burial: TEN GOLD CROWNS.\nFor information leading to the source of the fog: FIFTY GOLD CROWNS.\n\nWANTED\nThe woman known as THE GREY WIDOW, for witchcraft, the raising of fog and the drowning of honest folk.\nTall, past fifty, white-haired, a scar through the left eyebrow. Last seen on the Gull Steps carrying a lantern that burns without oil.\nONE HUNDRED GOLD CROWNS ALIVE. TWENTY-FIVE DEAD.\nApproach with care. She is known to speak with the fog.\n\nSet by our hand and seal,\nAlderman Silas Croft, for the Council\n\n\nDM notes: The Grey Widow is Agathe Merrow, a retired lamplighter-priest who is trying to stop the fog, not make it. Her lantern “that burns without oil” is a relic that pushes the fog back (an Ember Lantern from FOD Originals works well). She speaks with the fog because she is bargaining with what lives in it. The true source is Alderman Silas Croft himself: he struck a bargain with the thing in the fog for a fair wind and full nets, paid in drowned townsfolk, and the curfew keeps witnesses indoors. The “fifty crowns for the source” bounty is a trap: anyone who asks about it is visited by the grey-ribbon wardens.\nUse it as an opening hook (the heroes arrive and read the notice), or let the players chase the Widow and discover they are hunting the wrong person. The bounty on drowned is honest, but each body the heroes bring to the chapel lets them learn that every one of the dead was in debt to Croft. Pairs with the handout A Letter Sealed in Grey Wax: the missing cartographer saw what Croft does at night.',
        },
      },
    ],
    adventure: null,
  });
})(typeof window !== 'undefined' ? window : globalThis);
