// City orders (docs/TECH.md section 24.2, GDD 7.3 and 10.3). Conquer City, Chain Conquest and Siege live
// in assault.ts and Defend City (wall men, posts, the patrol and the sally) in defend.ts; both
// are exported from here.

export { conquerCity, conquerPlanText, orderChainConquest, orderConquer, orderSiege } from './assault';
export { defendNote, orderDefendCity } from './defend';
