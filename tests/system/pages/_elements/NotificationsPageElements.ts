import { type BasePageElements } from './BasePageElements';

// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
export class NotificationsPageElements implements BasePageElements {
  url = '/#/notifications';
  viewOperationButton = 'View Operation'; // notifications.details.viewOperation
  rowUnavailableText = "This notification can't be displayed"; // notifications.rowUnavailable
}
