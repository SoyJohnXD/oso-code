# Expand-contract slicing

Read at §5 when a contract, a signature or a schema with many consumers changes.

Offer three steps, each leaving every check green:

1. **EXPAND** adds the new form beside the old.
2. **MIGRATE** moves consumers in independently verifiable slices.
3. **CONTRACT** deletes the old form, its Verify proving zero remaining consumers before the delete lands.
