/**
 * DirectHome BC — Automated Test Suite Runner
 * Runs unit and integration tests for:
 * 1. BC Real Estate Commission & Cash-Back Calculator
 * 2. Input-safety helpers
 * 3. Seller Listing Wizard & Image Processing
 */

import { runCalculatorTests } from './calculator.test';
import { runSecurityTests } from './security.test';
import { runLinkGuardTests } from './linkGuard.test';
import { runWizardTests } from './wizard.test';
import { runSignTests } from './sign.test';
import { runCoachTests } from './coach.test';
import { runBillingTests } from './billing.test';
import { runReviewTests } from './review.test';
import { runExampleTests } from './examples.test';
import { runEmailTests } from './email.test';
import { runTextTests } from './text.test';
import { runAgentTests } from './agents.test';
import { runPrerenderTests } from './prerender.test';
import { runShareTests } from './share.test';
import { runArticleTests } from './articles.test';
import { runListingNewsTests } from './listingNews.test';
import { runBuyingCostTests } from './buyingCosts.test';
import { runSearchTests } from './search.test';
import { runMonitoringTests } from './monitoring.test';
import { runBrowseTests } from './browse.test';

async function main() {
  console.log('====================================================');
  console.log('🚀 DIRECTHOME BC — MVP AUTOMATED TEST SUITE');
  console.log('====================================================\n');

  try {
    runCalculatorTests();
    runSecurityTests();
    runLinkGuardTests();
    await runWizardTests();
    await runSignTests();
    runCoachTests();
    runBillingTests();
    runReviewTests();
    runExampleTests();
    runShareTests();
    runArticleTests();
    runBuyingCostTests();
    runSearchTests();
    runBrowseTests();
    runEmailTests();
    runTextTests();
    runAgentTests();
    runPrerenderTests();
    runListingNewsTests();
    runMonitoringTests();

    console.log('====================================================');
    console.log('✨ SUCCESS: ALL TEST SUITES PASSED WITHOUT ERRORS!');
    console.log('====================================================');
    process.exit(0);
  } catch (error: any) {
    console.error('\n❌ TEST FAILURE:');
    console.error(error.message || error);
    process.exit(1);
  }
}

main();
