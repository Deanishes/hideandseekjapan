/** bonus cards are no longer in the deck; the kinds stay so older saved games still load and count */
export type CardKind = 'bonus15' | 'bonus30' | 'bonus60' | 'bonus5' | 'bonus10' | 'bonus20' | 'cancelled' | 'signal' | 'amnesia' | 'veto'
  | 'slow' | 'missed' | 'toll' | 'camera' | 'lost';

export const CARD_INFO: Record<CardKind, { name: string; type: 'bonus' | 'curse' | 'action'; text: string; minutes?: number }> = {
  bonus15: { name: 'Added Time Bonus +15', type: 'bonus', text: 'Adds 15 min to the hider’s time if the hider still holds it when found.', minutes: 15 },
  bonus30: { name: 'Added Time Bonus +30', type: 'bonus', text: 'Adds 30 min to the hider’s time if the hider still holds it when found.', minutes: 30 },
  bonus60: { name: 'Added Time Bonus +60', type: 'bonus', text: 'Adds 60 min to the hider’s time if the hider still holds it when found.', minutes: 60 },
  bonus5: { name: 'Time bonus S', type: 'bonus', text: '+5 min on your final time if the hider still holds it.', minutes: 5 },
  bonus10: { name: 'Time bonus M', type: 'bonus', text: '+10 min on your final time if the hider still holds it.', minutes: 10 },
  bonus20: { name: 'Time bonus L', type: 'bonus', text: '+20 min on your final time if the hider still holds it.', minutes: 20 },
  cancelled: { name: 'Cancelled train', type: 'curse', text: 'Makes the seeker’s next ride take 45 min longer.', minutes: 45 },
  signal: { name: 'Signal failure', type: 'curse', text: 'Doubles every waiting time on the seeker’s next ride.' },
  amnesia: { name: 'Amnesia', type: 'curse', text: 'Locks one question category for the seeker’s next 3 questions.' },
  slow: { name: 'Local Trains Only', type: 'curse', text: 'No rapid or express services: the seeker’s next ride takes 50% longer.' },
  missed: { name: 'Missed Connection', type: 'curse', text: 'The seeker misses every connection on their next ride: +15 min for each train they board.' },
  toll: { name: 'Bridge Toll', type: 'curse', text: 'The seeker’s next question (or photo) costs double the time.' },
  camera: { name: 'Camera Shy', type: 'curse', text: 'The hider won’t send photos: Take a picture is locked for the seeker’s next 3 questions.' },
  lost: { name: 'Lost Ticket', type: 'curse', text: 'The seeker loses their ticket and queues for a new one: +20 min on their time, right now.', minutes: 20 },
  veto: { name: 'Veto', type: 'action', text: 'The hider refuses to answer the seeker’s next question. The seeker pays half its cost and can’t ask it again for 3 questions.' },
};

export const DECK: CardKind[] = [
  ...Array(3).fill('cancelled'),
  ...Array(3).fill('signal'),
  ...Array(2).fill('amnesia'),
  ...Array(2).fill('slow'),
  ...Array(2).fill('missed'),
  ...Array(2).fill('toll'),
  ...Array(2).fill('camera'),
  ...Array(2).fill('lost'),
  // Veto is the rare one: 1 in 10 cards
  ...Array(2).fill('veto'),
];
/** curses that wait for the seeker's next ride (one at a time) */
export const RIDE_CURSES: CardKind[] = ['cancelled', 'signal', 'slow', 'missed'];

export const HAND_LIMIT = 6;
/** cards the hider gets to choose from after a question (keeping one, or none): 2 or 3, never more.
 *  Questions are the only way to get cards; there is no hourly card any more. */
export const cardsOffered = (draws: number) => Math.min(3, Math.max(2, draws));
/** every question adds this much to the final time per card it draws (5 to 15 min a question) */
export const ASK_BONUS = 5;

export function cardValue(k: CardKind): number {
  // used for discarding when over the hand limit: lowest value goes first
  return { bonus15: 3, bonus30: 5, bonus60: 8, bonus5: 1, bonus10: 2, bonus20: 4, veto: 3, cancelled: 0, signal: 0, amnesia: 0, slow: 0, missed: 0, toll: 0, camera: 0, lost: 0 }[k];
}

// ---------------------------------------------------------------- seeker powers
// Earned by asking good questions (an answer that rules out a big share of the map).
export type SeekerKind = 'express' | 'freeAsk' | 'scout' | 'shield' | 'cleanse' | 'compass' | 'refund'
  | 'lookout' | 'announce' | 'bullet' | 'golden' | 'insider';

/** rare: the strong ones, only one copy each in the deck */
export const SEEKER_INFO: Record<SeekerKind, { name: string; text: string; icon: string; rare?: boolean }> = {
  express: { name: 'Express Pass', text: 'Gives the seeker’s next ride no waiting time: the train is already on the platform.', icon: 'zap' },
  freeAsk: { name: 'Free Question', text: 'Makes the seeker’s next question cost no game time.', icon: 'ticket' },
  scout: { name: 'Local Scout', text: 'A local tip rules out a fifth of the stations still possible, at random. Never the hiding spot.', icon: 'binoculars' },
  shield: { name: 'Shield', text: 'Blocks the next curse the hider plays on the seeker.', icon: 'shield' },
  cleanse: { name: 'Clear Signal', text: 'Removes every curse active on the seeker right now.', icon: 'sparkles' },
  compass: { name: 'Compass', text: 'Shows whether the hider is north, east, south or west of the seeker, and rules out the other three directions.', icon: 'compass', rare: true },
  refund: { name: 'Time Refund', text: 'Takes 15 minutes off the seeker’s game time.', icon: 'rewind' },
  lookout: { name: 'Lookout Tower', text: 'A free 25 km radar from where the seeker stands: inside or outside, the other side is ruled out.', icon: 'binoculars' },
  announce: { name: 'Platform Announcement', text: 'The seeker overhears whether the hider’s station sees more than 10,000 passengers a day, and rules out the rest.', icon: 'volume' },
  bullet: { name: 'Bullet Ticket', text: 'The seeker’s next ride is half the time on board: every train runs like a Shinkansen.', icon: 'shinkansen', rare: true },
  golden: { name: 'Golden Ticket', text: 'Takes 45 minutes off the seeker’s game time.', icon: 'bonus', rare: true },
  insider: { name: 'Regional Map', text: 'Shows which region the hider is in (Kanto, Kansai…), and rules out every station outside it.', icon: 'map', rare: true },
};

// the strong powers (rare) have one copy each: about 1 draw in 6 is rare
export const SEEKER_DECK: SeekerKind[] = [
  ...Array(4).fill('express'),
  ...Array(3).fill('freeAsk'),
  ...Array(2).fill('scout'),
  ...Array(3).fill('shield'),
  ...Array(2).fill('cleanse'),
  ...Array(3).fill('refund'),
  ...Array(3).fill('lookout'),
  ...Array(2).fill('announce'),
  'compass', 'bullet', 'golden', 'insider',
];
/** a power reward: draw this many and pick one */
export const POWER_CHOICE = 2;

export const SEEKER_HAND_LIMIT = 4;
/** share of the remaining stations an answer must rule out to earn a power */
export const REWARD_ONE = 0.25;
export const REWARD_TWO = 0.6;
