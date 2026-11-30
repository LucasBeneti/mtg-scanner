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

/** Conteúdo longo da tela Sobre, por idioma. */
export interface AboutContent {
  intro: string;
  howItWorks: AboutStep[];
  faq: AboutFaqItem[];
  creditGroups: AboutCreditGroup[];
  legalNotice: string;
}
