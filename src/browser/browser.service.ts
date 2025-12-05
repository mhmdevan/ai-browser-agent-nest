import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Browser, chromium, Page } from 'playwright';
import { AppConfigService } from '../config/config.service';
import { PageSnapshot, ActionableElement } from './page-snapshot';

@Injectable()
export class BrowserService implements OnModuleDestroy {
  private browser?: Browser;
  private page?: Page;
  private initialized = false;

  constructor(private readonly config: AppConfigService) {}

  private async ensureInit() {
    if (this.initialized) return;
    this.browser = await chromium.launch({ headless: this.config.headless });
    const context = await this.browser.newContext();
    this.page = await context.newPage();
    this.initialized = true;
  }

  private ensurePage(): Page {
    if (!this.page) {
      throw new Error('Browser is not initialized');
    }
    return this.page;
  }

  async navigate(url: string): Promise<string> {
    await this.ensureInit();
    const page = this.ensurePage();
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    return `Navigated to ${page.url()} (status: ${resp?.status()})`;
  }

  async clickByElementId(id: string): Promise<string> {
    await this.ensureInit();
    const page = this.ensurePage();
    await page.evaluate((elId) => {
      const mapping = (window as any).__AGENT_ELEMENTS__ as Record<
        string,
        HTMLElement
      >;
      if (!mapping || !mapping[elId]) {
        throw new Error(`Element ${elId} not found in mapping`);
      }
      mapping[elId].click();
    }, id);
    await page.waitForTimeout(1500);
    return `Clicked element ${id}`;
  }

  async typeIntoElementId(id: string, text: string): Promise<string> {
    await this.ensureInit();
    const page = this.ensurePage();
    await page.evaluate(
      (payload) => {
        const mapping = (window as any).__AGENT_ELEMENTS__ as Record<
          string,
          HTMLInputElement | HTMLTextAreaElement
        >;
        const el = mapping?.[payload.id];
        if (!el) throw new Error(`Element ${payload.id} not found`);
        el.focus();
        el.value = payload.text;
      },
      { id, text },
    );
    await page.waitForTimeout(500);
    return `Typed into ${id}: "${text.slice(0, 50)}"`;
  }

  async scroll(direction: 'up' | 'down', distance = 800): Promise<string> {
    await this.ensureInit();
    const page = this.ensurePage();
    await page.evaluate(
      (payload) => {
        const delta =
          payload.direction === 'down' ? payload.distance : -payload.distance;
        window.scrollBy({ top: delta, behavior: 'smooth' });
      },
      { direction, distance },
    );
    await page.waitForTimeout(1000);
    return `Scrolled ${direction}`;
  }

  async wait(ms: number): Promise<string> {
    await this.ensureInit();
    const page = this.ensurePage();
    await page.waitForTimeout(ms);
    return `Waited for ${ms} ms`;
  }

  async snapshot(): Promise<PageSnapshot> {
    await this.ensureInit();
    const page = this.ensurePage();

    const url = page.url();
    const title = await page.title();

    const result = await page.evaluate(() => {
      const clickableSelectors = [
        'a[href]',
        'button',
        "[role='button']",
        "input[type='submit']",
        "input[type='button']",
      ];
      const inputSelectors = [
        "input[type='text']",
        "input[type='email']",
        'textarea',
        'input:not([type])',
      ];

      const clickableNodes = Array.from(
        document.querySelectorAll<HTMLElement>(clickableSelectors.join(',')),
      );
      const inputNodes = Array.from(
        document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          inputSelectors.join(','),
        ),
      );

      const elements: any[] = [];
      (window as any).__AGENT_ELEMENTS__ = {};

      let idx = 0;

      function shortText(el: HTMLElement, max = 80): string {
        const t = (el.innerText || el.textContent || '')
          .trim()
          .replace(/\s+/g, ' ');
        return t.length > max ? t.slice(0, max) + '…' : t;
      }

      function addElement(el: HTMLElement, extra: Record<string, any> = {}) {
        const id = `el_${++idx}`;
        (window as any).__AGENT_ELEMENTS__[id] = el;
        elements.push({
          id,
          tag: el.tagName.toLowerCase(),
          text: shortText(el),
          role: el.getAttribute('role'),
          href: (el as HTMLAnchorElement).href || null,
          name: (el as any).name || null,
          ariaLabel: el.getAttribute('aria-label'),
          type: (el as any).type || null,
          ...extra,
        });
      }

      clickableNodes.forEach((el) => addElement(el));
      inputNodes.forEach((el) => addElement(el));

      const bodyText = document.body.innerText || '';
      const mainTextSample = bodyText
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .slice(0, 8)
        .join(' / ');

      return { mainTextSample, elements };
    });

    const actionableElements: ActionableElement[] = result.elements;
    return {
      url,
      title,
      mainTextSample: result.mainTextSample,
      actionableElements,
    };
  }

  async onModuleDestroy() {
    await this.browser?.close();
  }
}
