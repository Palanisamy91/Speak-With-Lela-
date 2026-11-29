import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { StorageService } from '../../core/storage.service';
import { IconComponent } from '../../shared/icon.component';
import { SpeakButtonComponent } from '../../shared/speak-button.component';
import {
  BLANK_ITEMS, COMMON_GROUPS, COMMON_WORDS, CommonGroup, CommonWord, MISTAKE_ITEMS, TRANSLATE_ITEMS,
} from './common-words-data';

type Mode = 'menu' | 'learn' | 'meaning' | 'word' | 'blank' | 'translate' | 'mistakes';
type QuizMode = Exclude<Mode, 'menu' | 'learn' | 'translate'>;

interface Question {
  prompt: string;
  hint?: string;
  options: string[];
  answer: string;
  /** Text shown after answering. */
  explain: string;
  /** English text that can be read aloud after answering. */
  speak?: string;
}

const BEST_KEY = 'lela.common-words.best.v1';
const QUIZ_LENGTH = 10;

function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Lower-case, straight quotes, no punctuation: so “Nobody is here” matches “nobody is here.” */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

@Component({
  selector: 'app-common-words',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, SpeakButtonComponent],
  template: `
    <section class="cw">
      <header class="head">
        @if (mode() === 'menu') {
          <a routerLink="/" class="back"><app-icon name="chevron-left" [size]="18" /> Home</a>
        } @else {
          <button type="button" class="back" (click)="goMenu()"><app-icon name="chevron-left" [size]="18" /> All activities</button>
        }
        <h1>Common Words Practice</h1>
        <p class="sub"><span lang="ta">ஆங்கிலச் சொற்கள் – தமிழ் பொருளுடன்</span></p>
      </header>

      <!-- ============ MENU ============ -->
      @if (mode() === 'menu') {
        <p class="intro">53 important English words — pronouns, pointing words, question words and everyday words — with Tamil meanings. Learn them, then practise.</p>
        <div class="menu">
          @for (m of menu; track m.mode) {
            <button type="button" class="menu-item" [style.--c]="m.color" [style.--t]="m.tint" (click)="open(m.mode)">
              <span class="m-icon"><app-icon [name]="m.icon" [size]="26" /></span>
              <span class="m-text">
                <strong>{{ m.title }}</strong>
                <span>{{ m.text }}</span>
                @if (m.best) { @if (bestOf(m.best) !== null) { <em class="best">Best: {{ bestOf(m.best) }}%</em> } }
              </span>
            </button>
          }
        </div>
      }

      <!-- ============ GROUP FILTER (learn / word quizzes) ============ -->
      @if (mode() === 'learn' || mode() === 'meaning' || mode() === 'word') {
        @if (!quizActive()) {
          <div class="chips" role="group" aria-label="Choose a group of words">
            <button type="button" class="chip" [class.on]="group() === 'all'" (click)="group.set('all')">All ({{ allWords.length }})</button>
            @for (g of groups; track g.key) {
              <button type="button" class="chip" [class.on]="group() === g.key" (click)="group.set(g.key)">{{ g.label }} ({{ countIn(g.key) }})</button>
            }
          </div>
        }
      }

      <!-- ============ LEARN ============ -->
      @if (mode() === 'learn') {
        <input class="search" type="search" placeholder="Search a word or Tamil meaning" [ngModel]="query()" (ngModelChange)="query.set($event)" aria-label="Search words" />
        @for (w of learnList(); track w.word) {
          <article class="word-card">
            <div class="wc-top">
              <h2>{{ w.word }}</h2>
              <app-speak-button [text]="w.word" />
            </div>
            <ul class="meanings" lang="ta">
              @for (m of w.meanings; track m[0]) {
                <li><span class="ta">{{ m[0] }}</span> @if (m[1]) { <small>{{ m[1] }}</small> }</li>
              }
            </ul>
            @for (e of w.examples; track e[0]) {
              <div class="example">
                <div class="en-line"><span>{{ e[0] }}</span><app-speak-button [text]="e[0]" /></div>
                <p class="ta" lang="ta">{{ e[1] }}</p>
                @if (e[2]) { <p class="ta" lang="ta">{{ e[2] }}</p> }
              </div>
            }
            <details class="use">
              <summary>How to use <span lang="ta">· பயன்பாடு</span></summary>
              <p>{{ w.useEn }}</p>
              <p class="ta" lang="ta">{{ w.useTa }}</p>
            </details>
          </article>
        } @empty {
          <p class="empty">No words match your search.</p>
        }
      }

      <!-- ============ QUIZ (meaning / word / blank / mistakes) ============ -->
      @if (quizActive()) {
        @if (!finished()) {
          @let q = current();
          @if (q) {
            <div class="progress" aria-label="Progress"><div [style.width.%]="(index() / questions().length) * 100"></div></div>
            <p class="count">Question {{ index() + 1 }} of {{ questions().length }} · Score {{ score() }}</p>
            <article class="card quiz">
              <p class="prompt" [attr.lang]="promptIsTamil() ? 'ta' : null">{{ q.prompt }}</p>
              @if (q.hint) { <p class="hint">{{ q.hint }}</p> }
              <div class="options">
                @for (o of q.options; track o) {
                  <button type="button" class="opt" [class.right]="picked() !== null && o === q.answer" [class.wrong]="picked() === o && o !== q.answer"
                    [disabled]="picked() !== null" [attr.lang]="optionIsTamil() ? 'ta' : null" (click)="pick(o)">{{ o }}</button>
                }
              </div>
              @if (picked() !== null) {
                <div class="result" [class.ok]="picked() === q.answer">
                  <strong>{{ picked() === q.answer ? '✓ Correct!' : '✗ Not quite.' }}</strong>
                  <p [attr.lang]="explainIsTamil() ? 'ta' : null">{{ q.explain }}</p>
                  @if (q.speak) { <app-speak-button [text]="q.speak" label="Listen" /> }
                </div>
                <button type="button" class="btn primary next" (click)="next()">{{ index() + 1 === questions().length ? 'See my score' : 'Next' }}</button>
              }
            </article>
          }
        } @else {
          <article class="card done">
            <h2>{{ percent() >= 80 ? 'Great work! 🎉' : percent() >= 50 ? 'Good effort!' : 'Keep practising!' }}</h2>
            <p class="big">{{ score() }} / {{ questions().length }}</p>
            <p>{{ percent() }}% correct</p>
            <div class="row">
              <button type="button" class="btn primary" (click)="startQuiz(activeQuiz()!)">Try again</button>
              <button type="button" class="btn" (click)="goMenu()">All activities</button>
            </div>
          </article>
        }
      }
      @if ((mode() === 'meaning' || mode() === 'word') && !quizActive()) {
        <article class="card start">
          <h2>{{ mode() === 'meaning' ? 'English → Tamil' : 'Tamil → English' }}</h2>
          <p>{{ mode() === 'meaning' ? 'You see an English word. Choose its Tamil meaning.' : 'You see a Tamil meaning. Choose the English word.' }} {{ QUIZ_LENGTH }} questions.</p>
          <button type="button" class="btn primary" (click)="startQuiz(mode() === 'meaning' ? 'meaning' : 'word')">Start quiz</button>
        </article>
      }
      @if ((mode() === 'blank' || mode() === 'mistakes') && !quizActive()) {
        <article class="card start">
          <h2>{{ mode() === 'blank' ? 'Fill in the blanks' : 'Spot the mistake' }}</h2>
          <p>{{ mode() === 'blank' ? 'Choose the correct word for each blank (Exercise A from the book).' : 'Choose the correct sentence. These are the common mistakes to avoid.' }}</p>
          <button type="button" class="btn primary" (click)="startQuiz(mode() === 'blank' ? 'blank' : 'mistakes')">Start</button>
        </article>
      }

      <!-- ============ TRANSLATE ============ -->
      @if (mode() === 'translate') {
        @if (!tFinished()) {
          <div class="progress" aria-label="Progress"><div [style.width.%]="(tIndex() / translateItems.length) * 100"></div></div>
          <p class="count">Sentence {{ tIndex() + 1 }} of {{ translateItems.length }} · Correct {{ tScore() }}</p>
          <article class="card quiz">
            <p class="hint">Translate into English</p>
            <p class="prompt" lang="ta">{{ tItem().ta }}</p>
            <input class="answer" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type the English sentence"
              [ngModel]="tInput()" (ngModelChange)="tInput.set($event)" [disabled]="tChecked()" (keydown.enter)="tChecked() ? tNext() : tCheck()" aria-label="Your English translation" />
            @if (!tChecked()) {
              <div class="row">
                <button type="button" class="btn primary" [disabled]="!tInput().trim()" (click)="tCheck()">Check</button>
                <button type="button" class="btn" (click)="tReveal()">Show answer</button>
              </div>
            } @else {
              <div class="result" [class.ok]="tCorrect()">
                <strong>{{ tCorrect() ? '✓ Correct!' : 'Answer:' }}</strong>
                <p class="ans">{{ tItem().en }}</p>
                <app-speak-button [text]="tItem().en" label="Listen" />
              </div>
              <button type="button" class="btn primary next" (click)="tNext()">{{ tIndex() + 1 === translateItems.length ? 'See my score' : 'Next' }}</button>
            }
          </article>
        } @else {
          <article class="card done">
            <h2>{{ tPercent() >= 80 ? 'Great work! 🎉' : tPercent() >= 50 ? 'Good effort!' : 'Keep practising!' }}</h2>
            <p class="big">{{ tScore() }} / {{ translateItems.length }}</p>
            <p>{{ tPercent() }}% correct</p>
            <div class="row">
              <button type="button" class="btn primary" (click)="startTranslate()">Try again</button>
              <button type="button" class="btn" (click)="goMenu()">All activities</button>
            </div>
          </article>
        }
      }
    </section>
  `,
  styles: `
    :host { display: block; }
    .cw { max-width: 760px; margin: 0 auto; padding-bottom: 28px; }
    .head h1 { margin: 6px 0 2px; font-size: 1.7rem; }
    .sub { margin: 0 0 8px; color: var(--muted); }
    .back { display: inline-flex; align-items: center; gap: 4px; padding: 6px 4px; border: 0; background: none; color: var(--primary-dark); font: inherit; font-weight: 700; text-decoration: none; cursor: pointer; }
    .intro { color: var(--muted); line-height: 1.5; margin: 4px 0 14px; }
    .menu { display: grid; gap: 10px; }
    .menu-item { display: flex; align-items: center; gap: 14px; text-align: left; width: 100%; padding: 14px; background: #fff; border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); font: inherit; color: var(--text); }
    .menu-item:hover { border-color: var(--c); box-shadow: var(--shadow-hover); }
    .m-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: 16px; background: var(--t); color: var(--c); }
    .m-text { display: flex; flex-direction: column; gap: 2px; } .m-text strong { font-size: 1.02rem; } .m-text span { font-size: .85rem; color: var(--muted); line-height: 1.35; }
    .best { font-style: normal; font-size: .8rem; font-weight: 700; color: var(--c); }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
    .chip { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border); background: #fff; font: inherit; font-size: .9rem; cursor: pointer; }
    .chip.on { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 600; }
    .search, .answer { width: 100%; box-sizing: border-box; padding: 12px 14px; margin: 4px 0 12px; border: 1px solid var(--border); border-radius: 12px; font: inherit; background: #fff; }
    .word-card { background: #fff; border: 1px solid var(--border); border-radius: 15px; padding: 14px 15px; margin: 0 0 12px; box-shadow: var(--shadow); }
    .wc-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .wc-top h2 { margin: 0; font-size: 1.4rem; color: var(--primary-dark); }
    .meanings { list-style: none; margin: 8px 0; padding: 10px 12px; background: #fff9e6; border-radius: 10px; }
    .meanings li { margin: 2px 0; } .meanings .ta { font-size: 1.1rem; font-weight: 700; color: #8a1c3c; }
    .meanings small { color: var(--muted); font-size: .78rem; }
    .example { margin: 10px 0; padding-left: 10px; border-left: 3px solid var(--primary-soft, #e5dbff); }
    .en-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-weight: 600; }
    .ta { color: #8a1c3c; margin: 3px 0; }
    .use { margin-top: 8px; font-size: .92rem; } .use summary { cursor: pointer; font-weight: 700; color: var(--primary-dark); padding: 4px 0; }
    .use p { margin: 6px 0; line-height: 1.5; } .use .ta { color: #1c4e8a; }
    .empty { text-align: center; color: var(--muted); }
    .start, .done { text-align: center; } .start h2, .done h2 { margin-top: 0; } .start p { color: var(--muted); }
    .big { font-size: 2.2rem; font-weight: 800; margin: 4px 0; color: var(--primary-dark); }
    .progress { height: 8px; border-radius: 6px; background: #ece8f7; overflow: hidden; margin: 8px 0 4px; } .progress div { height: 100%; background: var(--primary); transition: width .25s; }
    .count { margin: 4px 0 10px; font-size: .88rem; color: var(--muted); }
    .quiz .prompt { font-size: 1.5rem; font-weight: 700; margin: 4px 0 6px; line-height: 1.3; }
    .hint { color: var(--muted); font-size: .9rem; margin: 0 0 6px; }
    .options { display: grid; gap: 10px; margin: 12px 0; }
    .opt { padding: 13px 14px; text-align: left; font: inherit; font-size: 1.05rem; background: #fff; border: 2px solid var(--border); border-radius: 12px; cursor: pointer; }
    .opt:hover:not(:disabled) { border-color: var(--primary); background: var(--primary-tint, #f3f0ff); }
    .opt.right { border-color: #2f9e44; background: #ebfbee; } .opt.wrong { border-color: #e03131; background: #fff0f0; }
    .opt:disabled { cursor: default; }
    .result { margin: 8px 0; padding: 10px 12px; border-radius: 12px; background: #fff0f0; } .result.ok { background: #ebfbee; }
    .result p { margin: 4px 0 8px; line-height: 1.45; } .result .ans { font-weight: 700; font-size: 1.1rem; }
    .next { width: 100%; margin-top: 6px; }
    @media (min-width: 768px) { .options { grid-template-columns: 1fr 1fr; } .menu { grid-template-columns: 1fr 1fr; } }
  `,
})
export class CommonWordsComponent {
  private readonly storage = inject(StorageService);

  readonly QUIZ_LENGTH = QUIZ_LENGTH;
  readonly allWords = COMMON_WORDS;
  readonly groups = COMMON_GROUPS;
  readonly translateItems = TRANSLATE_ITEMS;

  readonly menu: { mode: Mode; title: string; text: string; icon: string; color: string; tint: string; best?: string }[] = [
    { mode: 'learn', title: 'Learn the words', text: 'Tamil meanings, examples you can listen to, and how to use each word.', icon: 'book', color: '#f08c00', tint: '#fff4e6' },
    { mode: 'meaning', title: 'English → Tamil quiz', text: 'See the English word, choose the Tamil meaning.', icon: 'translate', color: '#7048e8', tint: '#f3f0ff', best: 'meaning' },
    { mode: 'word', title: 'Tamil → English quiz', text: 'See the Tamil meaning, choose the English word.', icon: 'text', color: '#1c7ed6', tint: '#e7f5ff', best: 'word' },
    { mode: 'blank', title: 'Fill in the blanks', text: 'I / me, my / mine, he / him … 20 sentences from the book.', icon: 'edit', color: '#0c8599', tint: '#e3fafc', best: 'blank' },
    { mode: 'translate', title: 'Translate into English', text: 'Read the Tamil sentence and type it in English.', icon: 'chat', color: '#e64980', tint: '#fff0f6', best: 'translate' },
    { mode: 'mistakes', title: 'Spot the mistake', text: 'Choose the correct sentence: its / it’s, hers / her’s, everyone is …', icon: 'corrected', color: '#2f9e44', tint: '#ebfbee', best: 'mistakes' },
  ];

  readonly mode = signal<Mode>('menu');
  readonly group = signal<'all' | CommonGroup>('all');
  readonly query = signal('');

  // quiz state
  readonly activeQuiz = signal<QuizMode | null>(null);
  readonly questions = signal<Question[]>([]);
  readonly index = signal(0);
  readonly score = signal(0);
  readonly picked = signal<string | null>(null);
  readonly finished = signal(false);
  readonly quizActive = computed(() => this.activeQuiz() !== null);
  readonly current = computed(() => this.questions()[this.index()] ?? null);
  readonly percent = computed(() => this.questions().length ? Math.round((this.score() / this.questions().length) * 100) : 0);
  readonly promptIsTamil = computed(() => this.activeQuiz() === 'word');
  readonly optionIsTamil = computed(() => this.activeQuiz() === 'meaning');
  readonly explainIsTamil = computed(() => false);

  // translate state
  readonly tOrder = signal<number[]>([]);
  readonly tIndex = signal(0);
  readonly tScore = signal(0);
  readonly tInput = signal('');
  readonly tChecked = signal(false);
  readonly tCorrect = signal(false);
  readonly tFinished = signal(false);
  readonly tItem = computed(() => TRANSLATE_ITEMS[this.tOrder()[this.tIndex()] ?? 0]);
  readonly tPercent = computed(() => Math.round((this.tScore() / TRANSLATE_ITEMS.length) * 100));

  private readonly best = signal<Record<string, number>>(this.readBest());

  readonly learnList = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.wordsIn(this.group()).filter((w) =>
      !q || w.word.toLowerCase().includes(q) || w.meanings.some((m) => m[0].includes(q) || (m[1] ?? '').toLowerCase().includes(q)));
  });

  countIn(group: CommonGroup): number { return COMMON_WORDS.filter((w) => w.group === group).length; }
  bestOf(key: string): number | null { return this.best()[key] ?? null; }

  open(mode: Mode): void {
    this.resetQuiz();
    this.query.set('');
    this.mode.set(mode);
    if (mode === 'blank' || mode === 'mistakes') this.startQuiz(mode);
    if (mode === 'translate') this.startTranslate();
  }

  goMenu(): void { this.resetQuiz(); this.mode.set('menu'); }

  // ---------- quizzes ----------
  startQuiz(kind: QuizMode): void {
    this.activeQuiz.set(kind);
    this.questions.set(this.buildQuestions(kind));
    this.index.set(0); this.score.set(0); this.picked.set(null); this.finished.set(false);
  }

  pick(option: string): void {
    const q = this.current();
    if (!q || this.picked() !== null) return;
    this.picked.set(option);
    if (option === q.answer) this.score.update((s) => s + 1);
  }

  next(): void {
    if (this.index() + 1 >= this.questions().length) {
      this.finished.set(true);
      this.saveBest(this.activeQuiz()!, this.percent());
      return;
    }
    this.index.update((i) => i + 1);
    this.picked.set(null);
  }

  private resetQuiz(): void {
    this.activeQuiz.set(null); this.questions.set([]); this.finished.set(false); this.picked.set(null);
  }

  private wordsIn(group: 'all' | CommonGroup): CommonWord[] {
    return group === 'all' ? COMMON_WORDS : COMMON_WORDS.filter((w) => w.group === group);
  }

  private buildQuestions(kind: QuizMode): Question[] {
    if (kind === 'blank') {
      return shuffle(BLANK_ITEMS).map((b) => ({
        prompt: b.q, hint: 'Choose the correct word', options: [...b.options], answer: b.answer,
        explain: b.q.replace('___', b.answer), speak: b.q.replace('___', b.answer),
      }));
    }
    if (kind === 'mistakes') {
      return shuffle(MISTAKE_ITEMS).map((m) => ({
        prompt: 'Which sentence is correct?', options: shuffle([m.wrong, m.right]), answer: m.right,
        explain: `${m.right}  —  ${m.ta}`, speak: m.right,
      }));
    }
    const pool = shuffle(this.wordsIn(this.group())).slice(0, QUIZ_LENGTH);
    return pool.map((w) => kind === 'meaning' ? this.meaningQuestion(w) : this.wordQuestion(w));
  }

  /** English word → pick the Tamil meaning. */
  private meaningQuestion(w: CommonWord): Question {
    const answer = w.meanings[0][0];
    const own = new Set(w.meanings.map((m) => m[0]));
    const options = new Set<string>([answer]);
    for (const other of shuffle(COMMON_WORDS)) {
      const t = other.meanings[0][0];
      if (options.size >= 4) break;
      if (other.word !== w.word && !own.has(t)) options.add(t);
    }
    return {
      prompt: w.word, hint: 'Choose the Tamil meaning', options: shuffle([...options]), answer,
      explain: `${w.word} = ${w.meanings.map((m) => m[0]).join(' · ')}`, speak: w.examples[0][0],
    };
  }

  /** Tamil meaning → pick the English word. Distractors never share the Tamil meaning shown. */
  private wordQuestion(w: CommonWord): Question {
    const shown = w.meanings[0][0];
    const options = new Set<string>([w.word]);
    for (const other of shuffle(COMMON_WORDS)) {
      if (options.size >= 4) break;
      if (other.word !== w.word && !other.meanings.some((m) => m[0] === shown)) options.add(other.word);
    }
    return {
      prompt: shown, hint: 'Which English word means this?', options: shuffle([...options]), answer: w.word,
      explain: `${shown} = ${w.word}.  Example: ${w.examples[0][0]}`, speak: w.examples[0][0],
    };
  }

  // ---------- translate ----------
  startTranslate(): void {
    this.tOrder.set(shuffle(TRANSLATE_ITEMS.map((_, i) => i)));
    this.tIndex.set(0); this.tScore.set(0); this.tInput.set(''); this.tChecked.set(false); this.tCorrect.set(false); this.tFinished.set(false);
  }

  tCheck(): void {
    const item = this.tItem();
    const mine = normalise(this.tInput());
    const ok = [item.en, ...(item.alt ?? [])].some((a) => normalise(a) === mine);
    this.tCorrect.set(ok);
    if (ok) this.tScore.update((s) => s + 1);
    this.tChecked.set(true);
  }

  tReveal(): void { this.tCorrect.set(false); this.tChecked.set(true); }

  tNext(): void {
    if (this.tIndex() + 1 >= TRANSLATE_ITEMS.length) {
      this.tFinished.set(true);
      this.saveBest('translate', this.tPercent());
      return;
    }
    this.tIndex.update((i) => i + 1);
    this.tInput.set(''); this.tChecked.set(false); this.tCorrect.set(false);
  }

  // ---------- best scores (kept on this device) ----------
  private readBest(): Record<string, number> {
    try { return JSON.parse(this.storage.read(BEST_KEY) || '{}') as Record<string, number>; } catch { return {}; }
  }
  private saveBest(key: string, percent: number): void {
    if (percent <= (this.best()[key] ?? -1)) return;
    const next = { ...this.best(), [key]: percent };
    this.best.set(next);
    this.storage.write(BEST_KEY, JSON.stringify(next));
  }
}
