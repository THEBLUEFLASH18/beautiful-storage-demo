# Beautiful Storage

A stockroom operator records two mailers leaving a bin. The confirmation never arrives. Can the operator safely send the same request again, and should the team reorder?

![Retrying a stock movement leaves six mailers in the bin and a suggested order of 36 units](docs/walkthrough.png)

This interactive demo adapts the stock movement and reorder rules from Beautiful Storage. It adds an explicit retry experiment. The six products and 13 weeks of history are fictional. The app runs in a single browser tab without credentials or external services.

## Run locally

Serve the repository root with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost on port 8000](http://127.0.0.1:8000/). Refresh the page or select **Reset demo** to restore the original stockroom.

## Walk through a lost confirmation

1. Select **Kraft mailers**. The bin starts with 8 units. The team has used 65 in 13 weeks, averaging 5 per week. An eight-week target of 40 means a suggested order of 32.
2. Leave **Use stock** at 2 units and select **Record**. Stock falls to 6. The ledger shows a single new movement. Demand rises to 67 units, the target rounds up to 42 and the suggested order increases to 36.
3. Select **Retry last**. The original request ID is reused. Stock stays at 6 and no second movement appears.
4. Choose **Set count**, enter 4 and record the correction. The count changes without increasing the consumption estimate. Switch to **Receive** to see how a restock affects the recommendation.

Each click on **Record** creates a new request. Only **Retry last** replays a previous request for the selected item.

## How the decision works

| Component | Responsibility |
| --- | --- |
| [Stock engine](stock.mjs) | Validate the command, apply the actual change, return a receipt and calculate a reorder recommendation. |
| [Browser controller](app.mjs) | Keep one in-memory snapshot, filter the catalog, dispatch commands and render weekly demand and recent movements. |
| [Tests](stock.test.mjs) | Exercise retries, conflicting IDs, stock shortages, time boundaries and forecast calculations. |

The engine stores a receipt for every accepted request, even if the bin is already empty. A replay returns the first receipt alongside the current state. Reusing an ID with changed inputs raises an error. If an operator requests more units than are available, the engine records only the units actually removed.

Demand includes outbound usage and negative adjustments. Receipts and physical count corrections are excluded. The rate uses up to 13 weeks of history and a minimum observation period of one week. The app recommends an order at or below a positive minimum, or when estimated cover drops below three weeks. The target is eight weeks of consumption rounded up, with a floor of twice the minimum and at least one unit.

## Verify the rules

With Node.js 20 or newer, run the built-in test runner. No package installation is required.

```sh
node --test stock.test.mjs
```

## Deployment boundaries

This is a deterministic, single-tab simulation. Reloading clears the receipts. Separate tabs do not share stock or deduplicate requests. A multi-device implementation would require an authenticated service and a durable transaction that commits the balance, movement and uniquely keyed receipt together. The recommendation ignores open purchase orders, delivery lead times and seasonal demand. It never submits an order.
