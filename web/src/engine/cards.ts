/** bonus cards are no longer in the deck; the kinds stay so older saved games still load and count */
export type CardKind = 'bonus15' | 'bonus30' | 'bonus60' | 'bonus5' | 'bonus10' | 'bonus20' | 'cancelled' | 'signal' | 'amnesia' | 'veto';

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
  veto: { name: 'Veto', type: 'action', text: 'The hider refuses to answer the seeker’s next question. The seeker pays half its cost and can’t ask it again for 3 questions.' },
};

export const DECK: CardKind[] = [
  ...Array(4).fill('cancelled'),
  ...Array(4).fill('signal'),
  ...Array(3).fill('amnesia'),
  // Veto is the rare one: 1 in 12 cards (it was 4 in 15)
  ...Array(1).fill('veto'),
];

export const HAND_LIMIT = 6;
/** cards the hider gets to choose from after a question (keeping one, or none): 2 or 3, never more.
 *  Questions are the only way to get cards; there is no hourly card any more. */
export const cardsOffered = (draws: number) => Math.min(3, Math.max(2, draws));
/** every question adds this much to the final time per card it draws (5 to 15 min a question) */
export const ASK_BONUS = 5;

export function cardValue(k: CardKind): number {
  // used for discarding when over the hand limit: lowest value goes first
  return { bonus15: 3, bonus30: 5, bonus60: 8, bonus5: 1, bonus10: 2, bonus20: 4, veto: 3, cancelled: 0, signal: 0, amnesia: 0 }[k];
}

// ---------------------------------------------------------------- seeker powers
// Earned by asking good questions (an answer that rules out a big share of the map).
export type SeekerKind = 'express' | 'freeAsk' | 'scout' | 'shield' | 'cleanse' | 'compass' | 'refund';

export const SEEKER_INFO: Record<SeekerKind, { name: string; text: string; icon: string }> = {
  express: { name: 'Express Pass', text: 'Gives the seeker’s next ride no waiting time: the train is already on the platform.', icon: 'zap' },
  freeAsk: { name: 'Free Question', text: 'Makes the seeker’s next question cost no game time.', icon: 'ticket' },
  scout: { name: 'Local Scout', text: 'A local tip rules out a fifth of the stations still possible, at random. Never the hiding spot.', icon: 'binoculars' },
  shield: { name: 'Shield', text: 'Blocks the next curse the hider plays on the seeker.', icon: 'shield' },
  cleanse: { name: 'Clear Signal', text: 'Removes every curse active on the seeker right now.', icon: 'sparkles' },
  compass: { name: 'Compass', text: 'Shows whether the hider is north, east, south or west of the seeker, and rules out the other three directions.', icon: 'compass' },
  refund: { name: 'Time Refund', text: 'Takes 15 minutes off the seeker’s game time.', icon: 'rewind' },
};

export const SEEKER_DECK: SeekerKind[] = [
  ...Array(4).fill('express'),
  ...Array(3).fill('freeAsk'),
  ...Array(3).fill('scout'),
  ...Array(3).fill('shield'),
  ...Array(2).fill('cleanse'),
  ...Array(2).fill('compass'),
  ...Array(2).fill('refund'),
];

export const SEEKER_HAND_LIMIT = 4;
/** share of the remaining stations an answer must rule out to earn a power */
export const REWARD_ONE = 0.25;
export const REWARD_TWO = 0.6;
