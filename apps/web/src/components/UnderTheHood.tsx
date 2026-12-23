import type { DataSource, MealPlanMeta } from '@mealmate/contracts';

const SOURCE_STYLES: Record<DataSource, string> = {
  real: 'bg-emerald-100 text-emerald-900',
  cache: 'bg-sky-100 text-sky-900',
  mock: 'bg-stone-200 text-stone-900',
  fallback: 'bg-amber-100 text-amber-950',
};

const SERVICE_APIS: Record<keyof MealPlanMeta['services'], string> = {
  'recipe-service': 'Spoonacular',
  'food-service': 'Open Food Facts',
  'ai-service': 'Google Gemini',
};

/** The orchestration, for the live demo: request id, total time, and per service time and data source. */
export function UnderTheHood({ meta }: { meta: MealPlanMeta }) {
  return (
    <details className="rounded-2xl bg-stone-900 p-5 text-stone-100 shadow-sm">
      <summary className="cursor-pointer font-semibold">
        Under the hood <span className="font-normal text-stone-300">· {meta.durationMs} ms</span>
      </summary>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-stone-300">Request id</dt>
        <dd>
          <code className="rounded bg-stone-800 px-1.5 py-0.5">{meta.requestId}</code>
        </dd>
        <dt className="text-stone-300">Total time</dt>
        <dd>{meta.durationMs} ms (gateway)</dd>
      </dl>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Calls from the gateway to each service</caption>
          <thead className="text-stone-300">
            <tr>
              <th scope="col" className="py-1 pr-3 font-medium">Service</th>
              <th scope="col" className="py-1 pr-3 font-medium">External API</th>
              <th scope="col" className="py-1 pr-3 font-medium">Time</th>
              <th scope="col" className="py-1 pr-3 font-medium">Source</th>
              <th scope="col" className="py-1 font-medium">Calls</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(meta.services) as (keyof MealPlanMeta['services'])[]).map((name) => {
              const s = meta.services[name];
              return (
                <tr key={name} className="border-t border-stone-700">
                  <th scope="row" className="py-1.5 pr-3 font-mono font-normal">
                    {name}
                  </th>
                  <td className="py-1.5 pr-3 text-stone-300">{SERVICE_APIS[name]}</td>
                  <td className="py-1.5 pr-3">{s.called ? (s.durationMs === null ? 'failed' : `${s.durationMs} ms`) : 'not called'}</td>
                  <td className="py-1.5 pr-3">
                    {s.source ? (
                      <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${SOURCE_STYLES[s.source]}`}>{s.source}</span>
                    ) : (
                      '–'
                    )}
                  </td>
                  <td className="py-1.5">{s.calls}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-stone-300">
        recipe-service and food-service run in parallel; ai-service runs after both. Find this request in the service logs with its request
        id.
      </p>
      {meta.warnings.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-sm text-amber-200">
          {meta.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
