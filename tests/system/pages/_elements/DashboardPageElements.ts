import { TEST_IDS } from '@/shared/constants';

import { type BasePageElements } from './BasePageElements';

export class DashboardPageElements implements BasePageElements {
  url = '/#/dashboard';
  accountButton = TEST_IDS.COMMON.WALLET_BUTTON;

  // Portfolio Overview widget
  portfolioOverviewTitle = 'Portfolio Overview';
  assetsToggleLabel = 'Assets';
  networksToggleLabel = 'Networks';
  distributionLabel = 'Asset allocation';
  showAllLabel = 'Show all';
  holdingsByAssetLabel = 'Holdings by Asset';
  holdingsByChainLabel = 'Holdings by Networks';
  holdingRow = TEST_IDS.DASHBOARD.HOLDING_ROW;
  balanceTypeChipPrefix = TEST_IDS.DASHBOARD.BALANCE_TYPE_CHIP;

  // Accounts table widget
  /** Its footer: "Showing {rows} of {total} rows in {accounts} accounts". */
  accountsTableFooterPattern = /Showing \d+ of \d+ rows in \d+ accounts?/;
}
