import { useId } from 'react';
import { MealTypeSchema, type MealType } from '@mealmate/contracts';

/** The form keeps the numbers as text, so a field can be empty while typing. */
export interface GoalInput {
  mealType: MealType;
  targetKcal: string;
  maxKcal: string;
  minProteinG: string;
}

export const DEFAULT_GOAL: GoalInput = { mealType: 'lunch', targetKcal: '600', maxKcal: '', minProteinG: '45' };

const MEAL_LABELS: Record<MealType, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

interface Props {
  goal: GoalInput;
  onChange: (goal: GoalInput) => void;
}

export function GoalForm({ goal, onChange }: Props) {
  const id = useId();
  const set = <K extends keyof GoalInput>(key: K, value: GoalInput[K]) => onChange({ ...goal, [key]: value });
  const input = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base';

  return (
    <section aria-labelledby="goal-heading" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone-200">
      <h2 id="goal-heading" className="text-lg font-semibold">
        My goal
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={`${id}-meal`} className="block text-sm font-medium">
            Meal type
          </label>
          <select id={`${id}-meal`} value={goal.mealType} onChange={(e) => set('mealType', e.target.value as MealType)} className={input}>
            {MealTypeSchema.options.map((m) => (
              <option key={m} value={m}>
                {MEAL_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <label htmlFor={`${id}-target`} className="block text-sm font-medium">
            Target (kcal)
          </label>
          <input
            id={`${id}-target`}
            type="number"
            inputMode="numeric"
            min={1}
            max={5000}
            required
            value={goal.targetKcal}
            onChange={(e) => set('targetKcal', e.target.value)}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-max`} className="block text-sm font-medium">
            Max (kcal) <span className="font-normal text-stone-600">optional</span>
          </label>
          <input
            id={`${id}-max`}
            type="number"
            inputMode="numeric"
            min={1}
            max={5000}
            placeholder="none"
            value={goal.maxKcal}
            onChange={(e) => set('maxKcal', e.target.value)}
            className={input}
          />
        </div>
        <div>
          <label htmlFor={`${id}-protein`} className="block text-sm font-medium">
            Min protein (g)
          </label>
          <input
            id={`${id}-protein`}
            type="number"
            inputMode="numeric"
            min={0}
            max={500}
            value={goal.minProteinG}
            onChange={(e) => set('minProteinG', e.target.value)}
            className={input}
          />
        </div>
      </div>
    </section>
  );
}

/** Text fields -> MealGoal input (empty optional fields are left out). Validation happens with the contract schema. */
export function toGoal(g: GoalInput) {
  const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
  return {
    mealType: g.mealType,
    targetKcal: num(g.targetKcal),
    ...(num(g.maxKcal) !== undefined ? { maxKcal: num(g.maxKcal) } : {}),
    ...(num(g.minProteinG) !== undefined ? { minProteinG: num(g.minProteinG) } : {}),
  };
}
