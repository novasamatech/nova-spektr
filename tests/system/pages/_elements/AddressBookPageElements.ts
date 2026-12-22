import { type BasePageElements } from './BasePageElements';

// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
export class AddressBookPageElements implements BasePageElements {
  url = '/#/address-book';
  addContactButton = 'Add contact'; // addressBook.createContact.addContactButton
  contactNamePlaceholder = 'Enter name'; // addressBook.createContact.namePlaceholder
  contactAddressPlaceholder = 'Enter or paste an address'; // addressBook.createContact.accountIdPlaceholder
  contactNameExistsError = 'Name already in use'; // addressBook.createContact.nameExistsError
  searchPlaceholder = 'Search'; // addressBook.searchPlaceholder
  emptySearchLabel = 'No contact with entered name were found'; // addressBook.contactList.emptySearchLabel
  importButton = 'Import'; // addressBook.importContacts.button
  importSuccessToast = 'Contacts imported'; // addressBook.importContacts.success
  externalSourceTab = 'External source'; // addressBook.backendConfiguration.buttonLabel
}
