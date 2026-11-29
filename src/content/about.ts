export interface AboutStep {
  title: string;
  body: string;
}

export interface AboutFaqItem {
  question: string;
  answer: string;
}

export interface AboutCreditItem {
  name: string;
  detail: string;
}

export interface AboutCreditGroup {
  title: string;
  items: AboutCreditItem[];
}

export const aboutIntro =
  'O MTG Scanner organiza suas cartas, lê o código da edição pela câmera e acompanha o valor da sua coleção.';

export const howItWorks: AboutStep[] = [
  {
    title: 'Crie uma lista',
    body: 'Separe suas cartas por coleção, commander, vendas ou qualquer critério que faça sentido.',
  },
  {
    title: 'Escaneie o rodapé',
    body: 'Enquadre o código da edição e o número da carta. A leitura acontece no aparelho.',
  },
  {
    title: 'Confira o preço',
    body: 'O app consulta a Scryfall, mostra os acabamentos disponíveis e deixa você adicionar à lista.',
  },
  {
    title: 'Acompanhe o valor',
    body: 'Atualize as cotações quando quiser. Preços manuais e observações continuam valendo.',
  },
];

export const faq: AboutFaqItem[] = [
  {
    question: 'Preciso de internet?',
    answer:
      'A leitura da carta acontece no aparelho. Para buscar preços novos, sim; cotações já consultadas podem aparecer no cache.',
  },
  {
    question: 'De onde vêm os preços?',
    answer:
      'Da Scryfall, em dólar. A conversão para real usa uma cotação de referência e não inclui IOF.',
  },
  {
    question: 'Posso corrigir um preço?',
    answer:
      'Sim. Cada item aceita um preço manual e uma observação. O ajuste vale para todas as cópias daquele item.',
  },
  {
    question: 'O que é o preço de entrada?',
    answer:
      'É o valor no momento em que a carta foi adicionada. Ele serve de comparação com a cotação atual.',
  },
  {
    question: 'Onde ficam minhas listas?',
    answer:
      'No armazenamento local do aparelho. O app não exige conta.',
  },
];

export const creditGroups: AboutCreditGroup[] = [
  {
    title: 'Tipografia',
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
    title: 'Dados de cartas',
    items: [
      {
        name: 'Scryfall',
        detail: 'Preços, imagens e dados de cartas',
      },
    ],
  },
  {
    title: 'Tecnologia',
    items: [
      {
        name: 'Expo / React Native',
        detail: 'Base do aplicativo',
      },
      {
        name: 'ML Kit',
        detail: 'Leitura do código da carta no aparelho',
      },
      {
        name: 'SQLite',
        detail: 'Listas e cache local',
      },
      {
        name: 'PostHog',
        detail: 'Analytics do aplicativo',
      },
    ],
  },
];

export const legalNotice =
  'Magic: The Gathering é uma marca registrada da Wizards of the Coast. Este aplicativo não é afiliado, endossado ou patrocinado pela Wizards of the Coast.';
