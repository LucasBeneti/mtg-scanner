import type { AboutContent } from './about';

export const aboutEnUS: AboutContent = {
  intro:
    'MTG Scanner organizes your cards, reads the set code with the camera and tracks the value of your collection.',
  howItWorks: [
    {
      title: 'Create a list',
      body: 'Sort your cards by collection, commander, sales or any criteria that makes sense to you.',
    },
    {
      title: 'Scan the footer',
      body: 'Frame the set code and the collector number. The reading happens on the device.',
    },
    {
      title: 'Check the price',
      body: 'The app queries Scryfall, shows the available finishes and lets you add the card to a list.',
    },
    {
      title: 'Track the value',
      body: 'Update the rates whenever you want. Manual prices and notes remain valid.',
    },
  ],
  faq: [
    {
      question: 'Do I need internet?',
      answer:
        'The card reading happens on the device. To fetch new prices, yes; previously fetched rates may appear from the cache.',
    },
    {
      question: 'Where do the prices come from?',
      answer:
        'From Scryfall, in US dollars. Conversion to reais uses a reference rate and does not include IOF.',
    },
    {
      question: 'Can I fix a price?',
      answer:
        'Yes. Each item accepts a manual price and a note. The adjustment applies to every copy of that item.',
    },
    {
      question: 'What is the entry price?',
      answer:
        'It is the value at the moment the card was added. It works as a comparison against the current rate.',
    },
    {
      question: 'Where are my lists stored?',
      answer:
        "On the device's local storage. The app doesn't require an account.",
    },
  ],
  creditGroups: [
    {
      title: 'Typography',
      items: [
        {
          name: 'Clash Display',
          detail: 'Indian Type Foundry · Fontshare · ITF Free Font License',
        },
        {
          name: 'Zen Kaku Gothic New',
          detail: 'Google Fonts · SIL Open Font License',
        },
      ],
    },
    {
      title: 'Card data',
      items: [
        {
          name: 'Scryfall',
          detail: 'Card prices, images and data',
        },
      ],
    },
    {
      title: 'Technology',
      items: [
        {
          name: 'Expo / React Native',
          detail: 'App foundation',
        },
        {
          name: 'ML Kit',
          detail: 'On-device card code reading',
        },
        {
          name: 'SQLite',
          detail: 'Lists and local cache',
        },
        {
          name: 'PostHog',
          detail: 'App analytics',
        },
      ],
    },
  ],
  legalNotice:
    'Magic: The Gathering is a trademark of Wizards of the Coast. This app is not affiliated with, endorsed or sponsored by Wizards of the Coast.',
};
