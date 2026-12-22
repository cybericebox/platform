import {setup} from "./scenarios/setup";
import {participants} from "./scenarios/participants";
import {organizer} from "./scenarios/organizer";
import {texts} from "./scenarios/texts";
import {resultsPage} from "./scenarios/resultsPage";
import {reminders} from "./scenarios/reminders";
import {rights} from "./scenarios/rights";
import {modules} from "./scenarios/modules";
import {sweep} from "./scenarios/sweep";
import {entrycode} from "./scenarios/entrycode";
import {firstSolveBonus} from "./scenarios/firstSolveBonus";
import {scoringAndChoices} from "./scenarios/scoring";

// One story, in this order: the organizer builds the event, the people join and play, the organizer works on what happened,
// the second part brings the text questions, then the reminders, the rights and the sweep of every reader.
setup();
participants();
organizer();
texts();
resultsPage();
firstSolveBonus();
reminders();
rights();
entrycode();
scoringAndChoices();
modules();
sweep();
