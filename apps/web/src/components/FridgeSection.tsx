import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Product } from '@mealmate/contracts';
import { api, ApiError, friendlyMessage } from '../api';

/** One chip in "My fridge". `name` goes to the recipe search; `barcode` brings product data. */
export interface FridgeItem {
  name: string;
  barcode?: string;
  /** Product name from Open Food Facts, shown under the chip. */
  productName?: string;
}

interface Props {
  items: FridgeItem[];
  onAdd: (item: FridgeItem) => void;
  onRemove: (index: number) => void;
}

export function FridgeSection({ items, onAdd, onRemove }: Props) {
  return (
    <section aria-labelledby="fridge-heading" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <h2 id="fridge-heading" className="text-lg font-semibold">
        My fridge
      </h2>
      <p className="mt-1 text-sm text-stone-600">Type what you have (pick a product for nutrition data), or enter a barcode.</p>

      <div className="mt-4 space-y-4">
        <ProductSearch onAdd={onAdd} />
        <BarcodeForm onAdd={onAdd} />
      </div>

      {items.length === 0 ? (
        <p className="mt-4 text-sm text-stone-600">No items yet.</p>
      ) : (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Items in my fridge">
          {items.map((item, i) => (
            <li
              key={`${item.name}-${item.barcode ?? ''}-${i}`}
              className="flex items-center gap-2 rounded-full bg-emerald-50 py-1 pl-3 pr-1 text-sm ring-1 ring-emerald-200"
            >
              <span>
                <span className="font-medium text-emerald-950">{item.name}</span>
                {item.productName && item.productName !== item.name && (
                  <span className="ml-1 text-emerald-800">· {item.productName}</span>
                )}
                {item.barcode && <span className="ml-1 text-xs text-emerald-800">({item.barcode})</span>}
              </span>
              <button
                type="button"
                onClick={() => onRemove(i)}
                aria-label={`Remove ${item.name}`}
                className="grid h-6 w-6 place-items-center rounded-full text-emerald-900 hover:bg-emerald-200"
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Accessible combobox: free text, plus up to 5 product suggestions from Open Food Facts (via the gateway). */
function ProductSearch({ onAdd }: { onAdd: (item: FridgeItem) => void }) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<Product[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searchProblem, setSearchProblem] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const q = text.trim();
    clearTimeout(debounce.current);
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    debounce.current = setTimeout(() => {
      api
        .searchProducts(q, controller.signal)
        .then((products) => {
          setSuggestions(products);
          setSearchProblem(null);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setSuggestions([]);
          setSearchProblem(err instanceof ApiError ? `Product suggestions unavailable: ${friendlyMessage(err)}` : 'Product suggestions unavailable.');
        });
    }, 300);
    return () => {
      clearTimeout(debounce.current);
      controller.abort();
    };
  }, [text]);

  // Option 0 is always the free text; product suggestions follow.
  const options: { label: string; item: FridgeItem }[] = text.trim()
    ? [
        { label: `Add “${text.trim()}”`, item: { name: text.trim() } },
        ...suggestions.map((p) => ({
          label: `${p.name}${p.brand ? ` · ${p.brand}` : ''}`,
          // Keep the typed word as the name (better for the recipe search), add the product's barcode.
          item: { name: text.trim(), barcode: p.barcode, productName: p.name },
        })),
      ]
    : [];

  function choose(item: FridgeItem) {
    onAdd(item);
    setText('');
    setSuggestions([]);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = options[active >= 0 ? active : 0];
      if (chosen) choose(chosen.item);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  }

  const expanded = open && options.length > 0;
  return (
    <div className="relative">
      <label htmlFor={`${id}-input`} className="block text-sm font-medium">
        Add by name
      </label>
      <input
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${id}-opt-${active}` : undefined}
        autoComplete="off"
        placeholder="e.g. chicken breast, skyr"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base"
      />
      <p className="mt-1 text-xs text-stone-600">Press Enter to add, or use the arrow keys to choose a product.</p>
      {searchProblem && <p className="mt-1 text-xs text-amber-800">{searchProblem}</p>}
      <ul
        id={listId}
        role="listbox"
        aria-label="Suggestions"
        hidden={!expanded}
        className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg bg-white py-1 shadow-lg ring-1 ring-stone-200"
      >
        {options.map((o, i) => (
          <li
            key={`${o.label}-${o.item.barcode ?? 'text'}`}
            id={`${id}-opt-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown, not click: runs before the input loses focus
            onMouseDown={(e) => {
              e.preventDefault();
              choose(o.item);
            }}
            className={`cursor-pointer px-3 py-2 text-sm ${i === active ? 'bg-emerald-100' : 'hover:bg-stone-100'} ${i === 0 ? 'font-medium' : ''}`}
          >
            {o.label}
            {o.item.barcode && <span className="ml-1 text-xs text-stone-600">({o.item.barcode})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BarcodeForm({ onAdd }: { onAdd: (item: FridgeItem) => void }) {
  const id = useId();
  const [barcode, setBarcode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const code = barcode.trim();
    if (!/^\d{8,14}$/.test(code)) {
      setProblem('A barcode has 8 to 14 digits.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const product = await api.getProduct(code);
      onAdd({ name: product.name, barcode: product.barcode, productName: product.name });
      setBarcode('');
    } catch (err) {
      if (err instanceof ApiError && err.body?.error.code === 'PRODUCT_NOT_FOUND') {
        setProblem(`No product found for ${code}. You can add it by name instead.`);
      } else {
        setProblem(err instanceof ApiError ? friendlyMessage(err) : 'The barcode could not be looked up.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={`${id}-barcode`} className="block text-sm font-medium">
        Add by barcode
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id={`${id}-barcode`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="e.g. 20047559"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-base"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-stone-800 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
        >
          {busy ? 'Looking up…' : 'Add'}
        </button>
      </div>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-1 text-sm text-red-800">
          {problem}
        </p>
      )}
    </form>
  );
}
