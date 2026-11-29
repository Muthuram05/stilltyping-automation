// Starting points for a new automation. Links are placeholders the creator replaces.
import type { RuleInput } from './types';

export interface Template {
  id: string;
  name: string;
  description: string;
  emoji: string;
  draft: Partial<RuleInput>;
}

export const TEMPLATES: Template[] = [
  {
    id: 'guide',
    name: 'Free guide',
    description: 'Send a PDF, template or checklist to everyone who asks.',
    emoji: '📘',
    draft: {
      name: 'Free guide',
      keywords: 'guide, link, pdf',
      dm_message: "Hey {username}! Here's the free guide I promised 👉 https://example.com/guide\n\nSave this message so you don't lose it.",
      public_reply: 'Sent! Check your DMs 📩\nIt’s in your inbox, {username}\nDone! Check your requests folder if you don’t see it',
    },
  },
  {
    id: 'product',
    name: 'Product link',
    description: 'For shops: send the product from the reel with a discount code.',
    emoji: '🛍️',
    draft: {
      name: 'Product from reel',
      keywords: 'price, link, buy, details',
      dm_message: "Hi {username}! Here's the product from the reel 🛍️ https://example.com/product\n\nUse code REEL10 for 10% off today.",
      public_reply: 'Price and link sent to your DMs 💌',
    },
  },
  {
    id: 'waitlist',
    name: 'Course waitlist',
    description: 'Collect sign-ups for a course, cohort or launch.',
    emoji: '🎓',
    draft: {
      name: 'Course waitlist',
      keywords: 'waitlist, join, course',
      dm_message: "You're nearly in, {username}! 🎉 Add your name to the waitlist here: https://example.com/waitlist",
      public_reply: 'Waitlist link sent 🎓',
    },
  },
  {
    id: 'local',
    name: 'Tamil and Hindi keywords',
    description: 'Answer “link” whichever script your followers type it in.',
    emoji: '🗣️',
    draft: {
      name: 'Link in any language',
      keywords: 'link, லிங்க், लिंक',
      dm_message: 'Vanakkam {username} 🙏 Here’s the link: https://example.com',
      public_reply: 'DM-la anupiten 📩',
    },
  },
  {
    id: 'giveaway',
    name: 'Giveaway entry',
    description: 'Send entry steps once per person, however often they comment.',
    emoji: '🎁',
    draft: {
      name: 'Giveaway',
      keywords: 'giveaway, enter, win',
      once_per_person: true,
      dm_message: "You're in, {username}! 🎁 Finish your entry here: https://example.com/giveaway\n\nWinners are announced on Friday.",
      public_reply: 'Entry steps sent to your DMs 🎉',
    },
  },
  {
    id: 'booking',
    name: 'Book a call',
    description: 'For coaches and freelancers: send your booking page.',
    emoji: '📅',
    draft: {
      name: 'Book a call',
      keywords: 'book, call, collab',
      dm_message: 'Thanks for reaching out, {username}! Pick a time that suits you: https://example.com/book',
      public_reply: 'Booking link sent 📅',
    },
  },
];
