// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
export class ConfirmationModalElements {
  static confirmButton = 'Sign';
  static cancelButton = 'Cancel';
  static addToBasketButton = 'Add to basket'; // operation.addToBasket
  static continueButton = 'Continue';
  static backButton = 'Back';
  static duplicateAlertTitle = 'Same transaction already exist'; // operation.multisigExistsTitle
  static openOperationsButton = 'Open operations';
  /**
   * Accessible name of the sign button: "Sign" or "Sign with <wallet>", after
   * the wallet icon's name ("vault Sign with Polkadot Vault"). Anchoring on
   * `^Sign` matches nothing, which would let "Sign is hidden" assertions pass
   * on their own.
   */
  static signButtonName = /(^|\s)Sign( with [\w .]+)?$/;
}
