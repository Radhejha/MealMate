import { ApiError, friendlyMessage } from '../api';

/** A failed meal plan: friendly text, the failing service and the request id (for the logs). */
export function ErrorView({ error }: { error: ApiError }) {
  const e = error.body?.error;
  return (
    <div role="alert" className="rounded-2xl bg-red-50 p-5 text-red-950 ring-1 ring-red-200">
      <h2 className="font-semibold">Sorry, no meal plan this time</h2>
      <p className="mt-1">{friendlyMessage(error)}</p>
      {e && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          <dt className="font-medium">Failed service</dt>
          <dd>
            <code>{e.service}</code>
          </dd>
          <dt className="font-medium">Error</dt>
          <dd>
            <code>{e.code}</code>: {e.message}
          </dd>
          <dt className="font-medium">Request id</dt>
          <dd>
            <code>{e.requestId}</code>
          </dd>
        </dl>
      )}
    </div>
  );
}
