/** FOD Originals: official compendium content (monsters, NPCs, magic items, spells, hazards). Plain data, no UI. */
(function (global) {
  'use strict';
  var list = global.FogOriginals = global.FogOriginals || [];

  // Shorthands for homebrew action items (JS/Dashboard/homebrew/homebrew-model.js normalizes every field).
  function txt(name, text) { return { name: name, mode: 'text', text: text }; }
  function atk(name, o) {
    return {
      name: name, mode: 'attack', attackType: o.type || 'melee', ability: o.ability || 'str', reach: o.reach || 5, range: o.range || '',
      bonus: 0, dice: o.dice, die: o.die, damageType: o.damageType, extraDice: o.extraDice || 0, extraDie: o.extraDie || 6,
      extraType: o.extraType || '', addMod: o.addMod !== false, text: o.text || '',
    };
  }
  function sav(name, o) {
    return {
      name: name, mode: 'save', save: o.save, dcAbility: o.dcAbility, targets: o.targets, dice: o.dice, die: o.die,
      damageType: o.damageType, failure: o.failure || '', success: o.success == null ? 'Half damage.' : o.success, text: o.text || '',
    };
  }

  list.push(
    // -------------------------------------------------------------------------
    // Monsters
    // -------------------------------------------------------------------------
    {
      id: 'fod-haze-hound',
      type: 'monster',
      title: 'Haze Hound',
      summary: 'A lean, grey pack hunter that sees clearly through fog and melts into mist when cornered.',
      description: 'Haze hounds run wherever fog lies thick for days at a time: drowned moors, river valleys, the margins of old battlefields. Folk tales say they were once ordinary wolves that drank from pools where a dragon exhaled in its sleep. Whatever their origin, their eyes are the colour of wet slate and fog is no barrier to them.\n\nA pack of three to six circles its prey unseen, closes in all at once and drags the weakest to the ground. When the fight turns, a hound dissolves into vapour, slips between its attackers and re-forms a few strides away to try again.\n\nAt the table: use a pack as a first taste of a fog-bound region for levels 1 to 3. Fight them inside a fog bank so Fog Sight matters, and let clever players counter with light, wind or high ground. A lone hound trailing the party for a day makes good foreshadowing.',
      levelMin: 1, levelMax: 4,
      tags: ['beast', 'pack', 'fog', 'cr-1/2', 'low-level'],
      image: 'Assets/Pictures/originals/fod-haze-hound.webp', imageAlt: 'A lean grey hound-like pack hunter with pale glowing eyes, half its body dissolving into mist, crouched on a fog-covered moor at dusk, two more silhouettes of its pack behind it in the fog.',
      entries: [{
        kind: 'monster',
        name: 'Haze Hound',
        summary: 'A grey pack hunter that sees through fog and turns to mist to escape.',
        data: {
          description: 'Haze hounds hunt in packs inside fog banks, where their prey is blind and they are not. They prefer to drag a lone target down rather than face a group, and they retreat as mist when wounded.',
          size: 'Medium', type: 'Monstrosity', typeTags: '', alignment: 'Unaligned',
          ac: 13, acNote: 'Natural Armor', hitDice: 5, hpOverride: null, speed: '40 ft.',
          abilities: { str: 12, dex: 15, con: 12, int: 4, wis: 12, cha: 6 },
          saves: [], skills: { perception: 1, stealth: 1 }, initiativeProf: 0,
          vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: 'Darkvision 60 ft.', languages: '',
          cr: '1/2', legendaryUses: 3,
          traits: [
            txt('Fog Sight', 'The hound\'s vision isn\'t impeded by fog, mist, or smoke, magical or otherwise. While it is in a Lightly or Heavily Obscured area of fog or mist, it has Advantage on Dexterity (Stealth) checks.'),
            txt('Pack Tactics', 'The hound has Advantage on an attack roll against a creature if at least one of the hound\'s allies is within 5 feet of the creature and the ally doesn\'t have the Incapacitated condition.'),
          ],
          actions: [
            atk('Bite', { ability: 'dex', dice: 1, die: 8, damageType: 'Piercing', text: 'If the hound had Advantage on the attack roll and the target is Medium or smaller, the target has the Prone condition.' }),
          ],
          bonusActions: [
            txt('Dissolve (Recharge 5–6)', 'The hound turns into mist until the start of its next turn. While in this form, it has Resistance to Bludgeoning, Piercing, and Slashing damage, it can move through spaces as narrow as 1 inch without squeezing, and its movement doesn\'t provoke Opportunity Attacks. It can\'t make attacks while in this form.'),
          ],
          reactions: [], legendaryActions: [],
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-drowned-bellringer',
      type: 'monster',
      title: 'Drowned Bellringer',
      summary: 'A drowned sailor bound to a sunken warning bell, breathing freezing brine-fog and dragging the living under.',
      description: 'When a harbour bell fails to ring and a ship goes down in the fog, the drowned watch-keeper sometimes rises with the bell still clutched to its chest. Bellringers walk out of the surf at dusk, exhaling cold, salt-heavy fog, and toll their cracked bells for the ships and sailors that will never come home.\n\nA bellringer hooks a victim, hauls it close and forces seawater into its lungs. When several foes press it, it rings its bell: a sound that carries the panic of every soul who drowned within earshot.\n\nAt the table: place one at a lighthouse, a flooded crypt or a fishing village where boats keep vanishing. It is a solid solo threat for a party of four at level 3, or a boss with a few haze hounds or zombies at level 2. Bound to the Bell turns it into a mystery: the party must find the bell, wherever the tide has hidden it, to lay the bellringer to rest.',
      levelMin: 2, levelMax: 6,
      tags: ['undead', 'coastal', 'fog', 'cr-3', 'mystery'],
      image: 'Assets/Pictures/originals/fod-drowned-bellringer.webp', imageAlt: 'A drowned sailor undead, waterlogged coat and seaweed, chained to a huge barnacled bronze warning bell, exhaling freezing blue-white brine fog, standing in black shallow water on a rocky shore at night.',
      entries: [{
        kind: 'monster',
        name: 'Drowned Bellringer',
        summary: 'An undead watch-keeper bound to a sunken bell that grapples and drowns its victims.',
        data: {
          description: 'A drowned watch-keeper risen with its warning bell. It exhales cold brine-fog, drags victims close with a boat hook and rings its cracked bell to terrify anyone who hears it. It cannot truly die while its bell survives.',
          size: 'Medium', type: 'Undead', typeTags: '', alignment: 'Neutral Evil',
          ac: 13, acNote: 'Natural Armor', hitDice: 13, hpOverride: null, speed: '30 ft., Swim 30 ft.',
          abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 12, cha: 16 },
          saves: ['wis'], skills: { perception: 1 }, initiativeProf: 0,
          vulnerabilities: '', resistances: 'Cold', immunities: 'Poison; Exhaustion, Poisoned', gear: '', senses: 'Darkvision 60 ft.',
          languages: 'Understands the languages it knew in life but can\'t speak',
          cr: '3', legendaryUses: 3,
          traits: [
            txt('Exhaled Fog', 'The area within a 10-foot Emanation originating from the bellringer is Lightly Obscured by cold, briny fog. A wind of moderate or greater speed disperses the fog until the start of the bellringer\'s next turn.'),
            txt('Bound to the Bell', 'If the bellringer drops to 0 Hit Points while its bell is intact, its body collapses into seawater and it re-forms 24 hours later within 1 mile of the bell. The bell (AC 19, 20 HP, Immunity to Poison and Psychic damage) lies wherever the bellringer drowned. Destroying it, or ringing it on consecrated ground, ends this trait.'),
          ],
          actions: [
            txt('Multiattack', 'The bellringer makes two Drowning Hook attacks.'),
            atk('Drowning Hook', { dice: 1, die: 8, damageType: 'Slashing', text: 'If the target is Medium or smaller, it has the Grappled condition (escape DC 13). The bellringer can have only one creature Grappled at a time.' }),
            sav('Toll of the Drowned (Recharge 5–6)', { save: 'wis', dcAbility: 'cha', targets: 'each creature in a 30-foot Emanation originating from the bellringer that can hear the bell', dice: 3, die: 6, damageType: 'Psychic', failure: 'The target has the Frightened condition until the end of its next turn.' }),
          ],
          bonusActions: [
            sav('Drown', { save: 'con', dcAbility: 'cha', targets: 'one creature Grappled by the bellringer', dice: 2, die: 8, damageType: 'Necrotic', failure: 'The target coughs up seawater and can\'t speak or cast spells with a Verbal component until the end of its next turn.' }),
          ],
          reactions: [], legendaryActions: [],
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-veilmaw',
      type: 'monster',
      title: 'Veilmaw',
      summary: 'A drifting knot of mouths hidden inside a living fog bank, feeding on flesh and memory alike.',
      description: 'Travellers who come out of a veilmaw\'s fog alive rarely remember going in. The creature is a slow, hovering mass of grey flesh and too many mouths, wrapped in fog it exhales itself. It eats bodies, but it craves memories even more, and it speaks in the stolen voices of those it has fed on: a lost child calling for help, a dead captain giving orders.\n\nIn battle it lashes a target with a long tendril, pulls it into reach of its bites and, when several foes gather, exhales a cloud of stolen memories that drowns their minds in other people\'s lives.\n\nAt the table: a veilmaw is a great centrepiece for a mountain pass, a misty forest or a ruined city at levels 5 to 7. Seed its Mimicry early: voices in the fog that know the party\'s names. Reward preparation. Gust of Wind, strong natural wind or a high open place takes away its fog and with it its edge.',
      levelMin: 5, levelMax: 9,
      tags: ['aberration', 'fog', 'horror', 'cr-6', 'memory'],
      image: 'Assets/Pictures/originals/fod-veilmaw.webp', imageAlt: 'A large floating aberration hidden inside a dense bank of fog: many gaping toothy mouths faintly visible within the swirling grey, tendrils of mist reaching toward a lantern-lit forest path. Unsettling, not gory.',
      entries: [{
        kind: 'monster',
        name: 'Veilmaw',
        summary: 'A hovering aberration of many mouths that hides in its own fog and eats memories.',
        data: {
          description: 'A hovering mass of mouths inside a self-made fog bank. It mimics the voices of those whose memories it has eaten to lure prey, and it loses its advantage when wind tears its fog away.',
          size: 'Large', type: 'Aberration', typeTags: '', alignment: 'Neutral Evil',
          ac: 14, acNote: 'Natural Armor', hitDice: 16, hpOverride: null, speed: '10 ft., Fly 40 ft. (hover)',
          abilities: { str: 18, dex: 14, con: 17, int: 6, wis: 14, cha: 8 },
          saves: ['con', 'wis'], skills: { perception: 1, stealth: 1 }, initiativeProf: 0,
          vulnerabilities: '', resistances: 'Cold, Psychic', immunities: 'Prone', gear: '', senses: 'Blindsight 60 ft.',
          languages: 'Understands Common but can speak only by mimicry',
          cr: '6', legendaryUses: 3,
          traits: [
            txt('Veil of Fog', 'The area within a 15-foot Emanation originating from the veilmaw is Lightly Obscured by magical fog, which doesn\'t hinder the veilmaw\'s Blindsight. A wind of moderate or greater speed (such as from _Gust of Wind_) suppresses the fog until the start of the veilmaw\'s next turn. While the fog is suppressed, the veilmaw has Disadvantage on attack rolls.'),
            txt('Mimicry', 'The veilmaw can mimic the voice of any creature whose memories it has eaten. A creature that hears the voice can tell it is an imitation only with a successful DC 14 Wisdom (Insight) check.'),
          ],
          actions: [
            txt('Multiattack', 'The veilmaw makes two Bite attacks and one Lash attack.'),
            atk('Bite', { dice: 2, die: 6, damageType: 'Piercing', extraDice: 1, extraDie: 6, extraType: 'Psychic' }),
            atk('Lash', { reach: 15, dice: 1, die: 10, damageType: 'Bludgeoning', text: 'If the target is Large or smaller, the veilmaw pulls it up to 10 feet straight toward itself.' }),
            sav('Exhale Memories (Recharge 5–6)', { save: 'wis', dcAbility: 'con', targets: 'each creature in a 30-foot Cone', dice: 6, die: 8, damageType: 'Psychic', failure: 'Stolen memories crowd the target\'s mind: it can\'t take Reactions and has Disadvantage on attack rolls until the end of its next turn.' }),
          ],
          bonusActions: [], reactions: [], legendaryActions: [],
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-mistscale-wyrm',
      type: 'monster',
      title: 'Mistscale Wyrm',
      summary: 'A pale dragon that breathes freezing fog, vanishes into its own mist and whispers terror from within it.',
      description: 'Mistscale wyrms are pale, pearl-grey dragons that lair in sea caves, flooded quarries and mountain lakes where fog never lifts. Their scales are slick with condensation, and every breath they take adds to the shroud around their home. They are patient, territorial and vain: a mistscale often lets lesser monsters, cults or frightened villagers believe the fog itself is a god, as long as tribute keeps arriving.\n\nIn battle a wyrm opens with its breath, then fights from inside the fog it leaves behind, rending anyone who comes close and whispering threats into the minds of those who hang back. When it is struck, its body briefly turns to vapour and it drifts away.\n\nAt the table: a climactic solo foe for four characters of level 7 or 8, or a recurring villain at lower levels who appears, breathes and withdraws into the fog. Give the party ways to fight the shroud (wind, fire to burn away the mist, a lighthouse lens) and let them learn its tactics before the final battle.',
      levelMin: 7, levelMax: 12,
      tags: ['dragon', 'fog', 'boss', 'legendary', 'cr-10'],
      image: 'Assets/Pictures/originals/fod-mistscale-wyrm.webp', imageAlt: 'A pale pearl-grey dragon with slick scales emerging from its own swirling fog in a flooded sea cave, breath of freezing mist curling from its jaws, eyes glowing faint blue.',
      entries: [{
        kind: 'monster',
        name: 'Mistscale Wyrm',
        summary: 'A pale dragon with freezing fog breath, legendary actions and a mist-form reaction.',
        data: {
          description: 'A pearl-grey dragon that wraps its lair in permanent fog. It breathes freezing fog, fights from inside the mist it creates, whispers terror into the minds of distant foes and turns partly to vapour when struck.',
          size: 'Large', type: 'Dragon', typeTags: '', alignment: 'Neutral Evil',
          ac: 17, acNote: 'Natural Armor', hitDice: 17, hpOverride: null, speed: '40 ft., Fly 80 ft., Swim 40 ft.',
          abilities: { str: 20, dex: 14, con: 18, int: 14, wis: 15, cha: 17 },
          saves: ['dex', 'wis'], skills: { perception: 2, stealth: 1 }, initiativeProf: 1,
          vulnerabilities: '', resistances: '', immunities: 'Cold', gear: '', senses: 'Blindsight 30 ft., Darkvision 120 ft.',
          languages: 'Common, Draconic',
          cr: '10', legendaryUses: 3,
          traits: [
            txt('Amphibious', 'The wyrm can breathe air and water.'),
            txt('Fogborn', 'The wyrm\'s vision isn\'t impeded by fog, mist, or smoke, magical or otherwise. It has Advantage on Dexterity (Stealth) checks made while it is in a Lightly or Heavily Obscured area of fog or mist.'),
            txt('Legendary Resistance (2/Day)', 'If the wyrm fails a saving throw, it can choose to succeed instead.'),
          ],
          actions: [
            txt('Multiattack', 'The wyrm makes two Rend attacks.'),
            atk('Rend', { reach: 10, dice: 2, die: 8, damageType: 'Slashing', extraDice: 1, extraDie: 8, extraType: 'Cold' }),
            sav('Freezing Fog Breath (Recharge 5–6)', { save: 'con', dcAbility: 'con', targets: 'each creature in a 30-foot Cone', dice: 10, die: 8, damageType: 'Cold', failure: 'The target\'s Speed is halved until the end of its next turn.', text: 'The Cone then fills with fog and is Heavily Obscured until the end of the wyrm\'s next turn.' }),
          ],
          bonusActions: [],
          reactions: [
            txt('Mist Form', '_Trigger:_ The wyrm is hit by an attack roll. _Response:_ The wyrm\'s body partly dissolves into fog. It has Resistance to the damage of the triggering attack, and it then flies up to half its Fly Speed without provoking Opportunity Attacks.'),
          ],
          legendaryActions: [
            atk('Tail Lash', { reach: 15, dice: 1, die: 10, damageType: 'Bludgeoning', text: 'If the target is Large or smaller, the wyrm pushes it up to 10 feet straight away from itself.' }),
            txt('Fog Bank', 'The wyrm fills a 20-foot-radius Sphere centered on a point it can see within 120 feet with magical fog. The Sphere is Heavily Obscured until the end of the wyrm\'s next turn or until a wind of moderate or greater speed disperses it. The wyrm can\'t take this action again until the start of its next turn.'),
            sav('Chilling Whisper', { save: 'wis', dcAbility: 'cha', targets: 'one creature the wyrm can see within 90 feet', dice: 3, die: 8, damageType: 'Psychic', failure: 'The target has the Frightened condition until the end of its next turn.', success: '', text: 'The wyrm can\'t take this action again until the start of its next turn.' }),
          ],
        },
      }],
      adventure: null,
    },

    // -------------------------------------------------------------------------
    // NPCs
    // -------------------------------------------------------------------------
    {
      id: 'fod-sister-ondra-vell',
      type: 'npc',
      title: 'Sister Ondra Vell, Keeper of the Lantern Road',
      summary: 'A kindly lamplighter-priest who guides travellers safely through the fog, and quietly pays the fog its price.',
      description: 'Sister Ondra tends the lanterns along a road that crosses a fog-choked valley. For thirty years no traveller under her guidance has been lost, and the villages on either side treat her as a living saint. She heals, she feeds the poor, and she walks the road every night with her hooded lantern raised.\n\nThe truth is darker. The fog belongs to something old, and the road stays safe only because Ondra hands it one traveller each season: someone she judges cruel, alone or unwanted. She believes it is a fair trade. Lately the fog has begun to ask for more.\n\nPlot hooks: the party is hired to escort a merchant along the Lantern Road, and Ondra takes an unsettling interest in one of them. A pilgrim\'s family asks why their son never arrived, even though Ondra swears she saw him through. Ondra herself, terrified of the fog\'s new demands, quietly seeks heroes strong enough to end the pact, without ever admitting her part in it.\n\nAt the table: she works as an ally, a tragic villain or both in turn. Her stat block (CR 3) is built for a party of levels 2 to 5. She fights defensively, protecting allies with Shepherd\'s Warning and blinding foes with her lantern.',
      levelMin: 2, levelMax: 6,
      tags: ['npc', 'priest', 'fog', 'villain', 'ally', 'cr-3'],
      image: 'Assets/Pictures/originals/fod-sister-ondra-vell.webp', imageAlt: 'Half-length portrait of a kind middle-aged lamplighter priestess in a grey hooded travelling robe, holding a tall pole lantern with a warm flame, foggy road with distant lantern posts behind her, gentle but secretive exp',
      entries: [{
        kind: 'npc',
        name: 'Sister Ondra Vell',
        summary: 'Keeper of the Lantern Road: a beloved priest who secretly feeds one traveller a season to the fog.',
        data: {
          description: 'Ondra guides travellers along the fog-bound Lantern Road and is revered as a saint. Use her as a warm, helpful guide whose kindness hides a terrible bargain, then let the party discover the truth.',
          role: 'Lamplighter-priest and guide of the Lantern Road',
          appearance: 'A broad-shouldered woman in her late fifties with close-cropped grey hair, soot-stained grey robes over a chain shirt and a heavy staff from which a hooded iron lantern hangs.',
          personality: 'Warm, patient and practical; she remembers every traveller\'s name and asks after their families. She is slow to anger and quick to forgive small sins. Beneath the calm she carries a crushing, carefully hidden guilt, and she grows sharp and cold when anyone questions the safety of her road.',
          motivation: 'Keep the Lantern Road safe at any cost, and protect the villages that depend on it.',
          voice: 'Low and unhurried, with a soft rural accent. Calls everyone "traveller". Trims her lantern wick whenever she is uneasy.',
          secrets: 'Each season Ondra leads one traveller off the road and leaves them in the deep fog, as the price that keeps the rest safe. She chooses people she considers wicked or friendless. The presence in the fog has recently asked for two a season, and she has already chosen her next offering: one of the player characters, if the party seems unlikely to be missed. She keeps a ledger of every name she has given, hidden under the altar of her roadside chapel.',
          hasStats: true,
          size: 'Medium', type: 'Humanoid', typeTags: 'Cleric', alignment: 'Lawful Neutral',
          ac: 15, acNote: 'Chain Shirt, Shield', hitDice: 10, hpOverride: null, speed: '30 ft.',
          abilities: { str: 14, dex: 10, con: 14, int: 12, wis: 16, cha: 13 },
          saves: ['con', 'wis'], skills: { insight: 1, religion: 1, survival: 1 }, initiativeProf: 0,
          vulnerabilities: '', resistances: '', immunities: '', gear: 'Chain Shirt, Lantern Staff, Shield', senses: '',
          languages: 'Common, Draconic',
          cr: '3', legendaryUses: 3,
          traits: [],
          actions: [
            txt('Multiattack', 'Ondra makes two attacks, using Lantern Staff or Pale Flame in any combination.'),
            atk('Lantern Staff', { dice: 1, die: 8, damageType: 'Bludgeoning', extraDice: 1, extraDie: 6, extraType: 'Radiant' }),
            atk('Pale Flame', { type: 'ranged', ability: 'wis', range: '60', dice: 2, die: 6, damageType: 'Radiant' }),
            sav('Lantern Flare (Recharge 5–6)', { save: 'con', dcAbility: 'wis', targets: 'each creature in a 15-foot Cone', dice: 3, die: 8, damageType: 'Radiant', failure: 'The target has the Blinded condition until the end of its next turn.' }),
            txt('Spellcasting', 'Ondra casts one of the following spells, requiring no Material components and using Wisdom as the spellcasting ability (spell save DC 13):\n**At Will:** _Light, Thaumaturgy_\n**1/Day Each:** _Fog Cloud, Lesser Restoration, Sanctuary_'),
          ],
          bonusActions: [
            txt('Lantern Ward', 'Ondra raises her lantern. Until the start of her next turn, she and each ally within 10 feet of her can see normally through fog, mist, and smoke, magical or otherwise.'),
          ],
          reactions: [
            txt('Shepherd\'s Warning (2/Day)', '_Trigger:_ An ally Ondra can see within 30 feet of her is hit by an attack roll. _Response:_ The ally adds 3 to its AC against that attack, possibly causing it to miss.'),
          ],
          legendaryActions: [],
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-mags-tallow',
      type: 'npc',
      title: 'Mags Tallow, the Candlewright',
      summary: 'An old candle-maker whose fogcandles reveal what the mist hides, and let something in the mist look back.',
      description: 'Mags Tallow sells candles from a crooked shop at the edge of town. Most are ordinary tallow, but a few are fogcandles: grey tapers that burn with a cold blue flame and show, for as long as they burn, whatever the fog is hiding. Smugglers, hunters and grieving families all come to her door, and Mags knows more of the town\'s secrets than the magistrate does.\n\nEvery fogcandle is a window that opens both ways. Whatever lives in the fog sees through each lit candle, and Mags made that bargain willingly, years ago, to keep her son alive.\n\nPlot hooks: the party needs to cross a fog-bound marsh and Mags offers fogcandles at a suspiciously low price. A thieves\' guild that relies on her candles keeps being ambushed, and its leader wants the leak found. Mags asks the party to retrieve a lost box of wicks from a drowned chapel, and does not mention what braided them.\n\nAt the table: Mags is a shopkeeper, informant and slow-burning reveal. She has no combat statistics; she avoids violence and surrenders immediately if threatened. A fogcandle can be run as a candle that burns for 1 hour and lets anyone within 20 feet of it see normally through fog, mist and smoke.',
      levelMin: null, levelMax: null,
      tags: ['npc', 'merchant', 'informant', 'fog', 'secret'],
      image: 'Assets/Pictures/originals/fod-mags-tallow.webp', imageAlt: 'Half-length portrait of an old candle-maker woman in a cluttered candle workshop, holding up a pale candle whose flame burns through drifting fog; in the fog behind her a faint shadowy shape seems to watch.',
      entries: [{
        kind: 'npc',
        name: 'Mags Tallow',
        summary: 'A candle-maker and informant whose fogcandles reveal what the fog hides, and spy for it in return.',
        data: {
          description: 'Mags runs a candle shop and sells fogcandles that let their users see through fog. She is a source of rumours and supplies, and a secret window for the presence in the fog.',
          role: 'Candle-maker, rumour broker and unwilling spy',
          appearance: 'A stooped woman in her sixties with wax-scarred fingers, a leather apron hung with tapers, and one milky eye she keeps half-closed. She smells of tallow and smoke.',
          personality: 'Gruff and dry-humoured, she haggles hard and teases customers she likes. She is kind to children and stray cats and cruel to anyone who wastes her time. When she is caught out she deflects with jokes, and if pressed she goes very quiet.',
          motivation: 'Keep her son\'s voice with her, and keep the candle trade alive so she never has to explain why.',
          voice: 'Raspy, clipped and sardonic. Calls customers "duckling". Taps the counter twice before she tells a secret, and pinches out candle flames with her bare fingers.',
          secrets: 'Her son vanished into the fog ten years ago. Every night she hears his voice from the mist, and the presence there promised to keep him "alive" as long as she keeps making fogcandles from wicks it provides. Each candle lets it see everything around the flame. Mags knows that the ambushes, disappearances and stolen cargo in town follow her candles, and she has told herself not to think about it. If her son\'s voice is ever silenced she will help the party destroy the presence; until then, she will lie to protect the bargain.',
          hasStats: false,
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-teodric-sallow',
      type: 'npc',
      title: 'Teodric Sallow, the Mapless Cartographer',
      summary: 'A tireless mapmaker who charts the fog\'s shifting roads, and hides the fact that he called the fog in the first place.',
      description: 'Teodric Sallow is the only person who can still find his way through the fog that swallowed the old roads. His maps change from week to week because the paths inside the fog change, and he redraws them by candlelight, obsessively, in a tower of stacked parchment. Caravans pay a fortune for his newest charts, and scholars come to argue with him about whether the fog is weather, magic or something alive.\n\nWhat no one knows is that Teodric started it. Twenty years ago, grief-stricken after his wife was lost at sea, he performed a ritual from a forbidden atlas to "draw a road to wherever she is". The fog came that same night, and it has been spreading ever since.\n\nPlot hooks: Teodric hires the party to escort him to the fog\'s heart, claiming he wants to complete the great map. A rival scholar accuses him of hiding a map of a road that should not exist. A page of his newest chart shows the party\'s own camp, drawn before they arrived.\n\nAt the table: Teodric is a quest giver, an expert guide and the key to ending the fog. He has no combat statistics. He is brilliant, frail and deeply ashamed, and he may sacrifice himself to undo his ritual if the party shows him it can be done.',
      levelMin: null, levelMax: null,
      tags: ['npc', 'scholar', 'quest-giver', 'fog', 'secret'],
      image: 'Assets/Pictures/originals/fod-teodric-sallow.webp', imageAlt: 'Half-length portrait of a gaunt, tireless cartographer with ink-stained fingers and a satchel of rolled maps, poring over a map whose roads seem to shift, fog seeping through the window behind him.',
      entries: [{
        kind: 'npc',
        name: 'Teodric Sallow',
        summary: 'A cartographer who maps the fog\'s shifting roads and secretly caused the fog with a grief-driven ritual.',
        data: {
          description: 'Teodric is the leading expert on the fog and the only reliable guide through it. He secretly summoned it twenty years ago while trying to find his drowned wife, and the means to end it lies in his own notes.',
          role: 'Cartographer and fog guide',
          appearance: 'A thin, ink-stained man of about sixty with a wild white beard, three pairs of spectacles pushed into his hair and a coat whose many pockets bulge with compasses, chalk and folded parchment.',
          personality: 'Brilliant, absent-minded and talkative; he lectures on map projections to anyone who stands still. He is generous with knowledge but guards his oldest notebooks fiercely. Mention of drowning or the sea makes him fall silent and leave the room.',
          motivation: 'Finish the true map of the fog, and find the road his wife was lost on.',
          voice: 'Quick, breathless and precise. Speaks in distances and bearings ("two hundred paces north-north-east"). Absently sketches on whatever surface is nearest while he talks.',
          secrets: 'The fog is the result of his ritual from the Atlas of Unwalked Roads, which he still keeps sewn into his coat lining. The ritual opened a road to the realm of the drowned, and the fog is that realm leaking through. Reversing it requires the atlas, his own blood and a return to the exact spot where he performed the ritual, now the centre of the fog. He suspects this but has never dared to try. He has also seen his wife\'s face in the fog, and he is not sure he wants it to end.',
          hasStats: false,
        },
      }],
      adventure: null,
    },

    // -------------------------------------------------------------------------
    // Magic items
    // -------------------------------------------------------------------------
    {
      id: 'fod-fogpiercer-lantern',
      type: 'magic-item',
      title: 'Fogpiercer Lantern',
      summary: 'A hooded lantern whose cold light burns through fog and smoke and can outline invisible things.',
      description: 'Fogpiercer lanterns were forged for lighthouse keepers and road wardens in lands where the fog came alive. Their glass is ground from sea-crystal, and their flame burns a cold, steady white without oil.\n\nThe lantern is a practical answer to fog-based monsters and hazards: it lets a whole party see clearly through mist inside its light and can briefly strip away invisibility. It makes an excellent early reward before an adventure set in fog, or something to buy from a cautious merchant.\n\nAt the table: remember that the light also announces the party\'s position. Creatures in the dark will see the lantern coming long before its bearer sees them.',
      levelMin: 1, levelMax: 10,
      tags: ['magic-item', 'uncommon', 'light', 'fog', 'utility'],
      image: 'Assets/Pictures/originals/fod-fogpiercer-lantern.webp', imageAlt: 'Still life: an ornate hooded iron lantern on a dark wooden table, its cold white beam cutting a clear tunnel through thick fog and outlining the faint shape of an invisible figure.',
      entries: [{
        kind: 'magic-item',
        name: 'Fogpiercer Lantern',
        summary: 'A hooded lantern whose light pierces fog and smoke and can reveal invisible creatures.',
        data: {
          description: 'This hooded lantern burns without fuel. As a Bonus Action, you can light or douse it. While lit, it sheds Bright Light in a 30-foot radius and Dim Light for an additional 30 feet.\n\n**Fogpiercing.** Inside the lantern\'s Bright Light, fog, mist, and smoke, magical or not, don\'t make the area Lightly or Heavily Obscured for anyone.\n\n**Reveal the Hidden.** While the lantern is lit, you can take a Magic action and expend 1 charge. For 1 minute, every creature and object in the lantern\'s Bright Light that has the Invisible condition is outlined in grey light and gains no benefit from being Invisible while it remains in the Bright Light.\n\n**Charges.** The lantern has 3 charges and regains 1d3 expended charges daily at dawn.',
          category: 'Wondrous Item', baseItem: '', rarity: 'Uncommon', attunement: false, attunementBy: '',
          charges: 3, recharge: 'Regains 1d3 expended charges daily at dawn', curse: '',
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-mistwalkers-mantle',
      type: 'magic-item',
      title: 'Mistwalker\'s Mantle',
      summary: 'A cloak of grey, ever-damp wool that lets its wearer see through fog and briefly become fog.',
      description: 'These cloaks are woven from wool soaked for a year in dragon-breathed fog. The cloth never quite dries, and in cold air it trails wisps of vapour from its hem. Smugglers and scouts prize them above gold.\n\nThe mantle rewards mobile characters: a rogue can strike, turn to mist and drift away through a keyhole, and a spellcaster can escape a grapple by flowing out of it. Mist Form ends at the start of the wearer\'s next turn, so the wearer usually takes their action first and then becomes mist to move safely.\n\nAt the table: a strong reward for levels 5 to 10, especially for a party that has spent time fighting fog creatures. Recovering one from a defeated veilmaw or smuggler captain ties the item to your story.',
      levelMin: 5, levelMax: 14,
      tags: ['magic-item', 'rare', 'cloak', 'fog', 'mobility'],
      image: 'Assets/Pictures/originals/fod-mistwalkers-mantle.webp', imageAlt: 'Still life: a grey, ever-damp hooded wool cloak hanging on a stand, its hem dissolving into wisps of fog, droplets glistening, in a dim stone hall.',
      entries: [{
        kind: 'magic-item',
        name: 'Mistwalker\'s Mantle',
        summary: 'A damp grey cloak that grants Cold resistance, fog sight and a short-lived mist form.',
        data: {
          description: 'While you wear this cloak, you have Resistance to Cold damage, and you can see normally through fog, mist, and smoke, magical or not, out to 60 feet.\n\n**Mist Form.** As a Bonus Action, you can expend 1 charge to turn into a drifting shape of fog until the start of your next turn. Everything you are wearing and carrying transforms with you. Until the form ends, you have Resistance to Bludgeoning, Piercing, and Slashing damage; you have a Fly Speed of 30 feet and can hover; you can move through spaces as narrow as 1 inch without squeezing; and your movement doesn\'t provoke Opportunity Attacks. While in this form you can\'t attack, cast spells, or manipulate objects. If you have the Grappled or Restrained condition when you assume this form, that condition ends.\n\n**Charges.** The cloak has 3 charges and regains 1d3 expended charges daily at dawn.',
          category: 'Wondrous Item', baseItem: 'Cloak', rarity: 'Rare', attunement: true, attunementBy: '',
          charges: 3, recharge: 'Regains 1d3 expended charges daily at dawn', curse: '',
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-wyrmfog-blade',
      type: 'magic-item',
      title: 'Wyrmfog Blade',
      summary: 'A +2 sword quenched in a dragon\'s breath that bites with frost and can exhale a cone of freezing fog.',
      description: 'Legend says the first wyrmfog blade was quenched in the breath of a sleeping mist dragon by a smith who did not survive the morning. The steel is pale grey, always cold to the touch, and its edge leaves a thin trail of fog through the air.\n\nIn play the blade is a strong, reliable weapon that also gives a martial character a limited area attack once per day and a way to create cover. Its Wyrm\'s Exhale uses a fixed save DC, so it stays useful in any hands.\n\nAt the table: place it in a dragon\'s hoard, the tomb of a dragon-slayer or the treasury of a fog cult at levels 11 to 16. It is a fitting reward after defeating a mistscale wyrm.',
      levelMin: 11, levelMax: 20,
      tags: ['magic-item', 'very-rare', 'weapon', 'sword', 'cold', 'dragon'],
      image: 'Assets/Pictures/originals/fod-wyrmfog-blade.webp', imageAlt: 'Still life: a longsword with a frost-rimed steel blade and dragon-scale hilt lying on black velvet, freezing fog curling off the blade, crimson gem in the pommel.',
      entries: [{
        kind: 'magic-item',
        name: 'Wyrmfog Blade',
        summary: 'A +2 sword that deals extra Cold damage, sees through fog and exhales freezing fog.',
        data: {
          description: 'You gain a +2 bonus to attack rolls and damage rolls made with this magic weapon. When you hit with an attack using it, the target takes an extra 1d6 Cold damage.\n\n**Fog Sight.** While you hold the blade, you can see normally through fog, mist, and smoke, magical or not.\n\n**Shroud (1 Charge).** While holding the blade, you can expend 1 charge to cast _Fog Cloud_ (level 1 version) from it.\n\n**Wyrm\'s Exhale (2 Charges).** While holding the blade, you can take a Magic action and expend 2 charges to exhale freezing fog in a 30-foot Cone. Each creature in the Cone makes a DC 16 Constitution saving throw. On a failed save, a creature takes 27 (6d8) Cold damage and its Speed is halved until the end of its next turn. On a successful save, it takes half as much damage only. The Cone is then Heavily Obscured until the end of your next turn.\n\n**Charges.** The blade has 3 charges and regains 1d3 expended charges daily at dawn.',
          category: 'Weapon', baseItem: 'Any Sword', rarity: 'Very Rare', attunement: true, attunementBy: '',
          charges: 3, recharge: 'Regains 1d3 expended charges daily at dawn', curse: '',
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-ring-of-the-pale-promise',
      type: 'magic-item',
      title: 'Ring of the Pale Promise',
      summary: 'A cursed silver ring that shields its wearer while it slowly steals their memories for a dragon in the fog.',
      description: 'The ring is a band of pale silver set with a single grey pearl that seems to hold a wisp of moving fog. It feels protective from the moment it is worn, and it is: the ring wants its bearer alive, because every night it collects a little more of them for its maker.\n\nIt works best when the players do not know it is cursed. Let the wearer enjoy the bonus for a session or two, then describe the missing hours, the patch of scaled skin and the dreams of a pale eye in the fog. The curse is a ticking clock and a direct thread to whatever villain you choose as the ring\'s maker.\n\nAt the table: removing the curse should be a story beat, not a single spell slot. Remove Curse works, but the maker will notice the moment its window closes.',
      levelMin: 5, levelMax: 16,
      tags: ['magic-item', 'rare', 'ring', 'cursed', 'fog', 'dragon'],
      image: 'Assets/Pictures/originals/fod-ring-of-the-pale-promise.webp', imageAlt: 'Still life: a cursed silver ring with a pale moonstone resting on an old leather journal, ghostly wisps of fog drawn out of the ring toward the shadow of a dragon’s eye in the darkness.',
      entries: [{
        kind: 'magic-item',
        name: 'Ring of the Pale Promise',
        summary: 'A cursed ring granting +1 AC and saves while it steals memories and opens its wearer to a dragon\'s gaze.',
        data: {
          description: 'While wearing this ring, you gain a +1 bonus to Armor Class and saving throws, and you can see normally through fog, mist, and smoke, magical or not, out to 30 feet.',
          category: 'Ring', baseItem: '', rarity: 'Rare', attunement: true, attunementBy: '',
          charges: null, recharge: '',
          curse: 'This ring is cursed, a fact revealed only by an _Identify_ spell or when you attune to it. Once attuned, you can\'t remove the ring or end your Attunement to it voluntarily.\n\nEach day at dusk, you make a DC 15 Wisdom saving throw. On a failed save, you lose all memory of the preceding hour, and a patch of pale, scale-like skin spreads from the ring across your hand. Failed saves accumulate and are never reset by success.\n\nAfter your third failed save, the ring\'s maker (a mist dragon or another power of the DM\'s choice) can, once per day, see and hear through your senses for up to 1 hour without your knowledge. From then on you also have Disadvantage on saving throws against the maker\'s spells and abilities.\n\nThe curse ends if you are targeted by a _Remove Curse_ spell, which causes the ring to fall from your finger, or if the ring is returned to its maker. Ending the curse doesn\'t restore lost memories, but the scaled skin fades over 1d4 days.',
        },
      }],
      adventure: null,
    },

    // -------------------------------------------------------------------------
    // Spells
    // -------------------------------------------------------------------------
    {
      id: 'fod-whispering-fog',
      type: 'spell',
      title: 'Whispering Fog',
      summary: 'A level 1 spell: a sphere of murmuring fog that wounds minds with the voices of the lost and denies Reactions.',
      description: 'Whispering Fog is said to have been learned from the fog itself: casters who spend too long in haunted mist start to hear its voices, and the brave or foolish learn to throw them. The fog that forms is cold, grey and full of half-heard pleas.\n\nIt fills a different niche from other level 1 damage spells. It deals moderate Psychic damage in a small area at range, and on a failed save the target can\'t take Reactions, which lets allies move past enemies without provoking Opportunity Attacks. The lingering fog gives light cover for a minute.\n\nAt the table: suits bards, sorcerers, warlocks and wizards with a haunted or fog-touched theme. Psychic damage is rarely resisted, so the spell stays reliable through the early levels.',
      levelMin: 1, levelMax: 20,
      tags: ['spell', 'level-1', 'enchantment', 'psychic', 'fog'],
      image: 'Assets/Pictures/originals/fod-whispering-fog.webp', imageAlt: 'A robed spellcaster in a ruined courtyard conjuring a sphere of murmuring grey fog full of faint ghostly faces; enemies inside clutch their heads.',
      entries: [{
        kind: 'spell',
        name: 'Whispering Fog',
        summary: 'A sphere of murmuring fog deals Psychic damage and stops Reactions; the fog lingers for 1 minute.',
        data: {
          description: 'You breathe out a murmuring fog that rolls into a 10-foot-radius Sphere centered on a point within range, filled with the half-heard voices of the lost. Each creature in the Sphere makes a Wisdom saving throw. On a failed save, a creature takes 2d8 Psychic damage and can\'t take Reactions until the start of your next turn. On a successful save, a creature takes half as much damage only.\n\nThe fog lingers for the duration, making the Sphere Lightly Obscured. A wind of moderate or greater speed disperses it.',
          level: 1, school: 'Enchantment', classes: ['bard', 'sorcerer', 'warlock', 'wizard'], castingTime: 'Action', ritual: false,
          range: '60 feet', verbal: true, somatic: true, material: false, materials: '', duration: '1 minute', concentration: false,
          higherLevels: 'The damage increases by 1d8 for each spell slot level above 1.',
        },
      }],
      adventure: null,
    },
    {
      id: 'fod-breath-of-the-fog-wyrm',
      type: 'spell',
      title: 'Breath of the Fog Wyrm',
      summary: 'A level 3 spell: exhale a dragon\'s cone of freezing fog that damages, slows and leaves a blinding cloud behind.',
      description: 'Breath of the Fog Wyrm imitates the breath of the pale mist dragons, and old grimoires warn that the spell carries a trace of their hunger: casters report dreams of cold water and high caves. The caster\'s breath turns white and heavy, then pours out as freezing fog.\n\nCompared with other level 3 area spells, it covers a smaller area than a large explosion but adds two useful effects: it halves the Speed of creatures that fail, and it leaves a short-lived wall of fog that can cover a retreat or split a battlefield.\n\nAt the table: a natural fit for draconic sorcerers, winter druids and wizards who study dragons. Teach it as a reward from a dragon cult\'s library or a defeated mistscale wyrm\'s hoard.',
      levelMin: 5, levelMax: 20,
      tags: ['spell', 'level-3', 'evocation', 'cold', 'dragon', 'fog'],
      image: 'Assets/Pictures/originals/fod-breath-of-the-fog-wyrm.webp', imageAlt: 'A sorcerer exhaling a cone of freezing dragon-like fog across a battlefield, the shape of a spectral dragon head in the mist, frost spreading on the ground.',
      entries: [{
        kind: 'spell',
        name: 'Breath of the Fog Wyrm',
        summary: 'Exhale a 30-foot Cone of freezing fog that deals Cold damage, halves Speed and leaves the area Heavily Obscured.',
        data: {
          description: 'You exhale a torrent of freezing, dragon-born fog. Each creature in a 30-foot Cone originating from you makes a Constitution saving throw. On a failed save, a creature takes 6d8 Cold damage and its Speed is halved until the end of its next turn. On a successful save, a creature takes half as much damage only.\n\nThe fog then hangs in the Cone, which is Heavily Obscured until the end of your next turn. A wind of moderate or greater speed disperses it early.',
          level: 3, school: 'Evocation', classes: ['druid', 'sorcerer', 'wizard'], castingTime: 'Action', ritual: false,
          range: 'Self (30-foot Cone)', verbal: true, somatic: true, material: true, materials: 'a sliver of ice or a shed dragon scale',
          duration: 'Instantaneous', concentration: false,
          higherLevels: 'The damage increases by 1d8 for each spell slot level above 3.',
        },
      }],
      adventure: null,
    },

    // -------------------------------------------------------------------------
    // Hazards and traps
    // -------------------------------------------------------------------------
    {
      id: 'fod-frostbreath-vents',
      type: 'hazard',
      title: 'Frostbreath Vents',
      summary: 'A corridor trap where stone dragon heads exhale freezing fog, blinding and freezing anyone caught inside.',
      description: 'Dragon cults and paranoid wizards favour this trap for guarding the approach to a sanctum. Four stone dragon heads sit high in the walls of a corridor, their open jaws carved in mid-roar. When a hidden plate is pressed, they breathe out a blast of freezing magical fog that fills the corridor, leaving it blind and slick with frost.\n\nThe trap is designed to be discoverable. Frost on the carved nostrils, colder air and visible breath give attentive players a chance to notice it, and the sealed door\'s ring mechanism gives clever players a safe bypass.\n\nAt the table: use the tier table to match your party\'s level. The lingering fog and icy floor make it a strong opener for an ambush: guardians who can see through fog, such as haze hounds, attack while the party is blinded.',
      levelMin: 1, levelMax: 20,
      tags: ['trap', 'cold', 'fog', 'dungeon', 'scaling'],
      image: 'Assets/Pictures/originals/fod-frostbreath-vents.webp', imageAlt: 'A dungeon corridor lined with carved stone dragon heads on both walls, their mouths exhaling freezing fog across the floor, frost on the flagstones, a torch-lit adventurer silhouette at the far end.',
      entries: [{
        kind: 'other',
        name: 'Frostbreath Vents',
        summary: 'Trap (levels 1–20): dragon-head vents fill a corridor with freezing fog. Constitution save, Cold damage, Heavily Obscured, icy floor.',
        data: {
          category: 'Trap',
          description: '**Trap (Levels 1–20).** Four stone dragon heads set high in the walls of a 20-foot section of corridor, with three pressure plates hidden in the floor and a sealed door at the far end.\n\n**Trigger.** A creature steps on one of the pressure plates, or opens the sealed door without first turning its dragon-head ring a full turn counterclockwise.\n\n**Effect.** The dragon heads exhale freezing magical fog that fills a 20-foot Cube covering the corridor section. Each creature in the area makes a Constitution saving throw (see Scaling), taking Cold damage on a failed save or half as much damage on a successful one. The fog lingers for 1 minute, making the area Heavily Obscured; a wind of moderate or greater speed disperses it. Until the fog clears, the frost-slick floor is Difficult Terrain. The trap resets after 10 minutes.\n\n**Detect.** A successful DC 15 Wisdom (Perception) check notices frost on the carved nostrils and that breath mists more heavily here. Once the trap is noticed, a successful DC 13 Intelligence (Investigation) check locates the pressure plates and reveals the purpose of the door ring. _Detect Magic_ reveals an aura of Evocation magic around each head.\n\n**Disarm.** A successful DC 15 Dexterity (Sleight of Hand) check made with Thieves\' Tools wedges one pressure plate so it can\'t trigger (each plate must be wedged separately). A successful _Dispel Magic_ (DC 15) cast on a dragon head disables the whole trap for 1 hour. Turning the door ring counterclockwise before opening the door prevents the door from triggering the trap.\n\n**Countermeasures.** Stuffing all four heads\' mouths with cloth, wax or mud halves the trap\'s damage (reaching a head requires climbing or a successful DC 12 Strength (Athletics) check). Creatures with Resistance or Immunity to Cold damage, or the ability to see through magical fog, are much less hindered. A _Gust of Wind_ or similar effect clears the fog immediately.\n\n**Scaling.**\nLevels 1–4: DC 12 saving throw, 11 (2d10) Cold damage.\nLevels 5–10: DC 14 saving throw, 22 (4d10) Cold damage.\nLevels 11–16: DC 16 saving throw, 55 (10d10) Cold damage.\nLevels 17–20: DC 18 saving throw, 99 (18d10) Cold damage.',
        },
      }],
      adventure: null,
    }
  );
})(typeof window !== 'undefined' ? window : globalThis);
