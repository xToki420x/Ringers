/**
 * The announcer's recording script. Each cue has a few takes; a recording of
 * take n is saved as src/assets/announcer/<cue>-<n>.mp3 (or .m4a/.wav/.ogg)
 * and played in place of the device's speech voice. The lines say no names,
 * so one recording suits every pitcher. docs/announcer-script.md is the same
 * list laid out for recording.
 */

export interface Cue {
  /** How to say it. */
  note: string;
  /** The takes, in order: take n is file <cue>-<n>. */
  lines: string[];
}

export const SCRIPT = {
  'intro': {
    note: 'Big, warm opener — you are welcoming a crowd.',
    lines: [
      "Ladies and gentlemen, it's time to pitch some shoes!",
      'Welcome, folks! What a day for horseshoes!',
      "Here we go — let's see some ringers!",
      "Welcome, everybody! Let's see who's gonna throw the first ringer!",
    ],
  },
  'intro-funny': {
    note: 'A rare joke opener, played on its own now and then.',
    lines: ["Hello folks! Can't really tell you where we are today, 'cause I've been drinking too much!"],
  },
  'venue-backyard': { note: 'Friendly, fun.', lines: ['And here we are, live from the backyard!'] },
  'venue-park': { note: 'Friendly.', lines: ['Welcome to City Park!'] },
  'venue-lakeside': { note: 'Relaxed but excited.', lines: ['Live at Lakeside Pines!'] },
  'venue-fairgrounds': { note: 'County-fair showman.', lines: ['Welcome to the County Fairgrounds!'] },
  'venue-beach': { note: 'Sunny, upbeat.', lines: ['Live from the Boardwalk!'] },
  'venue-ranch': { note: 'Big and open.', lines: ['Welcome to the High Desert Ranch!'] },
  'venue-championship': { note: 'Arena announcer, huge.', lines: ['Here we are! Welcome to the Championship Grounds!'] },
  'ringer': {
    note: 'Punchy and loud — the crowd just jumped up.',
    lines: ['Ringer!', "Clang! That's a ringer!", 'Right around the iron!', 'Dead center!', 'Money! Right on the stake!', 'Oh, what a shoe!'],
  },
  'double': {
    note: 'Your biggest call — lose your mind a little.',
    lines: ['Double ringer!', 'Oh, baby, two for two!', 'Are you kidding me? A double!', 'Back to back! Both shoes on the stake!'],
  },
  'ontop': {
    note: 'Fast, dramatic — answering a ringer with a ringer.',
    lines: ['Right on top! Those ringers cancel!', 'Ringer on ringer! What a battle!', "No you don't! Covered it right up!"],
  },
  'knockoff': {
    note: 'Shock — a ringer just got knocked off.',
    lines: ['Oh! Knocked it clean off!', 'Bang! That ringer is gone!', 'What a hit! There goes the ringer!'],
  },
  'leaner': {
    note: 'Teasing, "so close".',
    lines: ['Ooh, a leaner! Right against the stake!', 'So close! Leaning on the pin!', "Leaning on the iron! That's a point!"],
  },
  'streak': {
    note: 'Rising excitement — the pitcher is on a roll.',
    lines: ["Another one! What a streak!", "Can't miss! Ringer after ringer!", 'Somebody stop this pitcher!'],
  },
  'comeback': {
    note: 'Building drama.',
    lines: ['What a comeback!', "Don't count them out! What a rally!", 'They have clawed it all the way back!'],
  },
  'tied': { note: 'Tense, excited.', lines: ['All square! Anybody’s game!', "We're all tied up!"] },
  'matchpoint': {
    note: 'Lean in — big moment coming.',
    lines: ['Match point!', 'One good shoe could end it!', 'Knocking on the door now!'],
  },
  'bothclose': { note: 'Edge of your seat.', lines: ['Both pitchers a ringer away from the win!'] },
  'lastinning': { note: 'Urgent.', lines: ['Final inning — here we go!', "Last inning! It's now or never!"] },
  'win': {
    note: 'Celebrate the player winning — huge.',
    lines: ["And it's over! What a performance!", 'Victory! Take a bow!', "That's the ballgame! What a win!"],
  },
  'loss': {
    note: 'Sympathetic, still upbeat.',
    lines: ['Tough loss. Shake it off and go again!', 'So close! Next time!', "That one got away. You'll get 'em next time!"],
  },
  'thriller': { note: 'Breathless after a close finish.', lines: ['What a finish! What a thriller!'] },
  'tierwon': {
    note: 'Trophy moment — proud and loud.',
    lines: ['Champion! On to the next stop!', 'You did it! The ladder keeps climbing!', 'What a run! Next stop on the tour!'],
  },
  'worldchamp': { note: 'The biggest call in the game.', lines: ['World Champion! What a journey from the backyard!'] },
} satisfies Record<string, Cue>;

export type CueId = keyof typeof SCRIPT;
