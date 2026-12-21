# Daily sales report

## Why

Every morning someone runs `npm run report` and waits. Nothing tells them whether it is moving, and when one store's data cannot be read the whole run dies and nobody gets a report. The report has to be something a shop manager can read without help.

## While it runs

The person waiting should never have to wonder. After each store finishes, the terminal says how many are done out of the total, for example `3 of 8 stores done`, together with the name of the store being read now. Percentages and time estimates are out: we would be inventing them. Internally the data talks about branches, but nobody who runs this knows that word, so anything a person reads says "store".

For the scheduled run there is a `--quiet` flag. It hides the progress, not the problems: failures are still printed.

## The report itself

One row per store, best sales first; stores that sold the same go in name order. A store that sold nothing still has its row, with a 0, because a missing row looks like an error. Refunds have their own column and are never subtracted from sales. Money is in whole pesos with a dot for thousands (`1.250.000`).

The file is `report-<date>.csv`. Running it twice for the same day must not silently replace the first file: that takes `--force`.

Once the file is ready it is emailed to the managers through SendGrid, and each day's figures are kept in a SQLite table so that later we can chart the last 90 days.

## When something fails

A store that cannot be read does not stop the others. At the end the failed ones are listed, each with its reason, and the process exits with code 1 so the scheduler notices. The closing message has to tell apart "the file was written" from "every store made it in"; today people see "done" and take it for both.
