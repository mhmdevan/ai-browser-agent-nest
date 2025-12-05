export interface ActionableElement {
  id: string;
  tag: string;
  text: string;
  role?: string | null;
  href?: string | null;
  name?: string | null;
  ariaLabel?: string | null;
  type?: string | null;
}

export interface PageSnapshot {
  url: string;
  title: string;
  mainTextSample: string;
  actionableElements: ActionableElement[];
}
