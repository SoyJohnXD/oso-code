# Discount policy

Approved by finance for every discount code.

- One discount code per order. A second code is refused.
- An unknown or expired code is refused: the checkout fails with an error that names the code and the reason.
- Percentage discounts round half up to the whole cent.
- The total never goes below zero; a larger discount stops at zero.
