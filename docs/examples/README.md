# docs/examples

Example requests for trying out the API by hand. They match the schemas in `packages/contracts`.

| File | Endpoint |
| --- | --- |
| `meal-plan-request.json` | `POST /meal-plan` on the gateway (port 4000) |

```bash
curl -X POST http://localhost:4000/meal-plan -H "content-type: application/json" --data-binary @docs/examples/meal-plan-request.json
```

On Windows PowerShell, write `curl.exe` instead of `curl`. In Windows PowerShell 5.1, `curl` is an alias for `Invoke-WebRequest`.
