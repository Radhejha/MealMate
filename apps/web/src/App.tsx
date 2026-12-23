import { useState, type FormEvent } from 'react';
import { MealPlanRequestSchema, type MealPlanResponse } from '@mealmate/contracts';
import { api, ApiError, newRequestId } from './api';
import { ErrorView } from './components/ErrorView';
import { FridgeSection, type FridgeItem } from './components/FridgeSection';
import { DEFAULT_GOAL, GoalForm, toGoal, type GoalInput } from './components/GoalForm';
import { ResultView } from './components/ResultView';

type State =
  | { status: 'idle' }
  | { status: 'loading'; requestId: string }
  | { status: 'done'; result: MealPlanResponse }
  | { status: 'error'; error: ApiError };

export function App() {
  const [items, setItems] = useState<FridgeItem[]>([]);
  const [goal, setGoal] = useState<GoalInput>(DEFAULT_GOAL);
  const [state, setState] = useState<State>({ status: 'idle' });
  const [problems, setProblems] = useState<string[]>([]);

  function addItem(item: FridgeItem) {
    setItems((current) =>
      current.some((i) => i.name.toLowerCase() === item.name.toLowerCase() && i.barcode === item.barcode) ? current : [...current, item],
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    // Same contract the gateway validates with, so the user sees problems before sending.
    const parsed = MealPlanRequestSchema.safeParse({
      fridgeItems: items.map(({ name, barcode }) => (barcode ? { name, barcode } : { name })),
      goal: toGoal(goal),
    });
    if (!parsed.success) {
      setProblems(parsed.error.issues.map(problemText));
      return;
    }
    setProblems([]);
    const requestId = newRequestId();
    setState({ status: 'loading', requestId });
    try {
      setState({ status: 'done', result: await api.mealPlan(parsed.data, requestId) });
    } catch (err) {
      setState({ status: 'error', error: err instanceof ApiError ? err : new ApiError(0, null, 'Something went wrong.') });
    }
  }

  const loading = state.status === 'loading';
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          <span className="text-emerald-800">Meal</span>Mate
        </h1>
        <p className="text-stone-700">Cook what you have, hit your meal goal.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-6">
          <FridgeSection items={items} onAdd={addItem} onRemove={(i) => setItems((cur) => cur.filter((_, j) => j !== i))} />
          <form onSubmit={submit} noValidate className="space-y-4">
            <GoalForm goal={goal} onChange={setGoal} />
            {problems.length > 0 && (
              <ul role="alert" className="list-disc rounded-xl bg-red-50 py-3 pl-8 pr-4 text-sm text-red-900 ring-1 ring-red-200">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full rounded-xl bg-emerald-700 px-5 py-3 text-base font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-70"
            >
              {loading ? 'Finding your meal…' : 'Find my meal'}
            </button>
          </form>
        </div>

        <section aria-label="Result" aria-live="polite" aria-busy={loading}>
          {state.status === 'idle' && (
            <p className="rounded-2xl border-2 border-dashed border-stone-300 p-8 text-center text-stone-600">
              Add what is in your fridge, set your goal and press <strong>Find my meal</strong>.
            </p>
          )}
          {state.status === 'loading' && (
            <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-stone-200">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-700" aria-hidden="true" />
              <p className="mt-3">Searching recipes, looking up your products and asking the AI…</p>
              <p className="mt-1 text-xs text-stone-600">
                Request id <code>{state.requestId}</code>
              </p>
            </div>
          )}
          {state.status === 'done' && <ResultView result={state.result} />}
          {state.status === 'error' && <ErrorView error={state.error} />}
        </section>
      </div>

      <footer className="mt-10 text-xs text-stone-600">
        Data: Spoonacular (recipes), Open Food Facts (products, ODbL), Google Gemini (AI pick). Nutrition values come from the databases, not
        from the AI.
      </footer>
    </div>
  );
}

function problemText(issue: { path: PropertyKey[]; message: string }): string {
  const path = issue.path.join('.');
  if (path === 'fridgeItems') return 'Add at least one item to your fridge.';
  if (path === 'goal.targetKcal') return 'Enter a target between 1 and 5000 kcal.';
  if (path === 'goal.maxKcal') return 'The maximum must be a whole number at least as high as the target.';
  if (path === 'goal.minProteinG') return 'Enter a minimum protein between 0 and 500 g.';
  return issue.message;
}
