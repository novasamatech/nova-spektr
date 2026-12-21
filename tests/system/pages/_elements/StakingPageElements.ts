import { type BasePageElements } from './BasePageElements';

// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
export class StakingPageElements implements BasePageElements {
  url = '/#/staking';
  manageStakeButton = 'Manage stake'; // staking.actions.manageStakePlaceholder
  changeRewardsDestinationAction = 'Change rewards destination'; // staking.actions.destinationLabel
}
