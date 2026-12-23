import type { AiPick, MealPlanResponse, Product, RecipeCandidate } from '@mealmate/contracts';
import { UnderTheHood } from './UnderTheHood';

const BADGES: Record<AiPick['source'], { label: string; className: string; title: string }> = {
  gemini: { label: 'AI pick', className: 'bg-emerald-100 text-emerald-900 ring-emerald-300', title: 'Chosen and explained by Google Gemini' },
  fallback: {
    label: 'Fallback pick',
    className: 'bg-amber-100 text-amber-950 ring-amber-300',
    title: 'The AI was not available, so the closest match to your goal was chosen by a simple rule',
  },
  mock: { label: 'Example pick', className: 'bg-stone-200 text-stone-900 ring-stone-300', title: 'Mock mode: example data, chosen by a simple rule' },
};

export function PickBadge({ source }: { source: AiPick['source'] }) {
  const b = BADGES[source];
  return (
    <span title={b.title} className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${b.className}`}>
      {b.label}
    </span>
  );
}

const round = (n: number) => Math.round(n);

export function ResultView({ result }: { result: MealPlanResponse }) {
  const { pick, candidates, shoppingList, products, meta, message } = result;
  const picked = pick ? candidates.find((c) => c.id === pick.recipeId) : undefined;
  const others = candidates.filter((c) => c.id !== picked?.id);

  return (
    <div className="space-y-6">
      {meta.warnings.length > 0 && (
        <div role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">
          <p className="font-semibold">Some data was not available:</p>
          <ul className="mt-1 list-disc pl-5">
            {meta.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {!pick || !picked ? (
        <p className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">{message ?? 'No recipe found.'}</p>
      ) : (
        <PickCard pick={pick} recipe={picked} />
      )}

      {shoppingList.length > 0 && (
        <section aria-labelledby="shopping-heading" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
          <h3 id="shopping-heading" className="font-semibold">
            Shopping list
          </h3>
          <p className="text-sm text-stone-600">Missing for the picked recipe:</p>
          <ul className="mt-2 grid list-disc gap-1 pl-5 sm:grid-cols-2">
            {shoppingList.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      )}

      {products.length > 0 && <ProductTable products={products} />}

      {others.length > 0 && (
        <section aria-labelledby="others-heading">
          <h3 id="others-heading" className="font-semibold">
            Other recipes
          </h3>
          <ul className="mt-2 grid gap-3 sm:grid-cols-2">
            {others.map((c) => (
              <li key={c.id}>
                <CandidateCard recipe={c} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <UnderTheHood meta={meta} />
    </div>
  );
}

function PickCard({ pick, recipe }: { pick: AiPick; recipe: RecipeCandidate }) {
  return (
    <article aria-labelledby="pick-title" className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-stone-200">
      {recipe.imageUrl && <img src={recipe.imageUrl} alt={recipe.title} className="h-48 w-full object-cover sm:h-64" />}
      <div className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <PickBadge source={pick.source} />
          {pick.promptVersion && <span className="text-xs text-stone-600">prompt {pick.promptVersion}</span>}
        </div>
        <h2 id="pick-title" className="mt-2 text-xl font-bold">
          {recipe.title}
        </h2>
        <p className="mt-1 text-sm text-stone-700">
          <strong>{round(recipe.kcal)} kcal</strong> · <strong>{round(recipe.proteinG)} g protein</strong> per serving
          {recipe.readyInMinutes && <> · {recipe.readyInMinutes} min</>}
        </p>
        <dl className="mt-4 space-y-3">
          <div>
            <dt className="text-sm font-semibold text-stone-700">Why this recipe</dt>
            <dd>{pick.why}</dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-stone-700">Tweak</dt>
            <dd>{pick.tweak}</dd>
          </div>
        </dl>
        {recipe.sourceUrl && (
          <a
            href={recipe.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-block text-sm font-medium text-emerald-800 underline underline-offset-2"
          >
            Open the full recipe<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </article>
  );
}

function CandidateCard({ recipe }: { recipe: RecipeCandidate }) {
  return (
    <article className="flex h-full gap-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone-200">
      {recipe.imageUrl && <img src={recipe.imageUrl} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-lg object-cover" />}
      <div className="min-w-0">
        <h4 className="text-sm font-semibold leading-snug">
          {recipe.sourceUrl ? (
            <a href={recipe.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">
              {recipe.title}
            </a>
          ) : (
            recipe.title
          )}
        </h4>
        <p className="text-xs text-stone-700">
          {round(recipe.kcal)} kcal · {round(recipe.proteinG)} g protein
          {recipe.missingIngredients.length > 0 && <> · {recipe.missingIngredients.length} missing</>}
        </p>
      </div>
    </article>
  );
}

const fmt = (v: number | null, unit: string) => (v === null ? '–' : `${Math.round(v * 10) / 10} ${unit}`);

function ProductTable({ products }: { products: Product[] }) {
  return (
    <section aria-labelledby="products-heading" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <h3 id="products-heading" className="font-semibold">
        Your scanned products
      </h3>
      <p className="text-sm text-stone-600">Per 100 g, from Open Food Facts.</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-stone-700">
            <tr>
              <th scope="col" className="py-1 pr-3 font-semibold">Product</th>
              <th scope="col" className="py-1 pr-3 font-semibold">kcal</th>
              <th scope="col" className="py-1 pr-3 font-semibold">Protein</th>
              <th scope="col" className="py-1 pr-3 font-semibold">Carbs</th>
              <th scope="col" className="py-1 pr-3 font-semibold">Fat</th>
              <th scope="col" className="py-1 font-semibold">Nutri-Score</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.barcode} className="border-t border-stone-200">
                <th scope="row" className="py-1.5 pr-3 font-normal">
                  {p.name}
                  {p.brand && <span className="text-stone-600"> · {p.brand}</span>}
                </th>
                <td className="py-1.5 pr-3">{fmt(p.nutrientsPer100g.energyKcal, '')}</td>
                <td className="py-1.5 pr-3">{fmt(p.nutrientsPer100g.proteinG, 'g')}</td>
                <td className="py-1.5 pr-3">{fmt(p.nutrientsPer100g.carbohydratesG, 'g')}</td>
                <td className="py-1.5 pr-3">{fmt(p.nutrientsPer100g.fatG, 'g')}</td>
                <td className="py-1.5 uppercase">{p.nutriScore ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
