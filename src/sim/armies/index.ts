// Armies (docs/TECH.md section 24.2): making armies, the army brain and every army order, labels and
// planned paths, reinforcements, doctrines and the player's override. The parts live beside this file:
// commands (army commands and order rules), members (membership), brain (the think schedule and skill
// auto-cast), march (routes, gathering and legs), engage (target rules), sense (what the owner sees and
// remembers), retreat (the Retreat button's per-squad run, TECH 32) and orders/ (one handler per order).

export { stepArmies } from './brain';
export { addProblem, applyArmyCommand, armyStrength, attackAreaOnRegion, createArmy, orderProblem, upgradeOrder } from './commands';
export { areaGroupOf, areaGroups, leaveAreaGroups, takesAttackArea } from './groups';
export { chooseStance, hasGeneral, joinsArmies, soldiersOf } from './members';
export { LINE_WEIGHT, soldierWeight, squadStrength } from './strength';
export { canRetreat, nearestOwnCity, retreatCity, stepRetreats } from './retreat';
export { conquerPlanText } from './orders/assault';
