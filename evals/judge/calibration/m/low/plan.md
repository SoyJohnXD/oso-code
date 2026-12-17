# Plan

I will add discount support.

- Create a new `DiscountEngine` class with a plugin system so more discount types can be added later.
- Add a database table for codes and an admin page to manage them.
- Codes can be stacked; invalid codes are ignored so checkout never fails.
- Round discounts down.
- Also add sales tax since we are touching checkout.

Then I will write the code and test it manually.
