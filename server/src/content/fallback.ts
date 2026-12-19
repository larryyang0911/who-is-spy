import type { ContentCategory } from '@shared/types';
import type { ContentCandidate } from './types';

/**
 * Fallback word-pair database, used when the AI service is not configured, slow or failing.
 * Each entry: [civilian word, spy word]. The two words are close enough that players can't tell
 * from a vague description which one they hold. Every entry must pass validateContent
 * (enforced by test/content.test.ts).
 */
type Pair = [civilianWord: string, spyWord: string];

const BANK: Record<ContentCategory, Pair[]> = {
  everyday: [
    ['牙刷', '牙線'],
    ['枕頭', '抱枕'],
    ['雨傘', '雨衣'],
    ['眼鏡', '墨鏡'],
    ['拖鞋', '涼鞋'],
    ['毛巾', '浴巾'],
    ['鑰匙', '門卡'],
    ['手錶', '鬧鐘'],
  ],
  food: [
    ['芒果冰', '雪花冰'],
    ['珍珠奶茶', '椰果奶茶'],
    ['小籠包', '湯包'],
    ['滷肉飯', '雞肉飯'],
    ['鍋貼', '水餃'],
    ['豆漿', '米漿'],
    ['蛋餅', '蔥油餅'],
    ['可樂', '沙士'],
  ],
  animals: [
    ['老虎', '獅子'],
    ['狼', '狐狸'],
    ['企鵝', '海豹'],
    ['海豚', '鯨魚'],
    ['兔子', '倉鼠'],
    ['蝴蝶', '蛾'],
    ['鱷魚', '蜥蜴'],
    ['貓頭鷹', '老鷹'],
  ],
  geography: [
    ['台北', '台中'],
    ['東京', '大阪'],
    ['日本', '韓國'],
    ['巴黎', '倫敦'],
    ['紐約', '洛杉磯'],
    ['墾丁', '綠島'],
    ['香港', '澳門'],
    ['泰國', '越南'],
  ],
  transport: [
    ['公車', '客運'],
    ['捷運', '輕軌'],
    ['腳踏車', '機車'],
    ['計程車', '自用車'],
    ['高鐵', '台鐵'],
    ['渡輪', '遊艇'],
    ['救護車', '消防車'],
    ['卡車', '貨櫃車'],
  ],
  aviation: [
    ['飛機', '直升機'],
    ['機長', '空服員'],
    ['登機證', '護照'],
    ['降落傘', '滑翔翼'],
    ['熱氣球', '飛艇'],
    ['頭等艙', '商務艙'],
    ['塔台', '燈塔'],
    ['免稅店', '便利商店'],
  ],
  technology: [
    ['手機', '平板'],
    ['筆電', '桌機'],
    ['耳機', '喇叭'],
    ['鍵盤', '滑鼠'],
    ['隨身碟', '硬碟'],
    ['充電器', '行動電源'],
    ['臉書', '推特'],
    ['智慧手錶', '運動手環'],
  ],
  entertainment: [
    ['電影', '電視劇'],
    ['演唱會', '音樂祭'],
    ['鋼琴', '吉他'],
    ['魔術', '馬戲團'],
    ['遊樂園', '動物園'],
    ['籃球', '排球'],
    ['象棋', '圍棋'],
    ['撲克牌', '麻將'],
  ],
  school: [
    ['老師', '教授'],
    ['考試', '作業'],
    ['鉛筆', '原子筆'],
    ['橡皮擦', '立可白'],
    ['圖書館', '自習室'],
    ['畢業典禮', '開學典禮'],
    ['校長', '主任'],
    ['運動會', '園遊會'],
  ],
  places: [
    ['醫院', '診所'],
    ['夜市', '菜市場'],
    ['海邊', '游泳池'],
    ['電影院', '劇場'],
    ['咖啡廳', '早餐店'],
    ['飯店', '民宿'],
    ['健身房', '操場'],
    ['寺廟', '教堂'],
  ],
  occupations: [
    ['醫生', '護理師'],
    ['警察', '保全'],
    ['廚師', '麵包師傅'],
    ['律師', '法官'],
    ['消防員', '救生員'],
    ['歌手', '演員'],
    ['記者', '主播'],
    ['工程師', '設計師'],
  ],
  nature: [
    ['太陽', '月亮'],
    ['颱風', '龍捲風'],
    ['下雨', '下雪'],
    ['玫瑰', '鬱金香'],
    ['大海', '湖泊'],
    ['森林', '草原'],
    ['彩虹', '極光'],
    ['火山', '溫泉'],
  ],
  abstract: [
    ['愛情', '友情'],
    ['快樂', '幸福'],
    ['夢想', '目標'],
    ['勇氣', '自信'],
    ['回憶', '懷念'],
    ['孤單', '寂寞'],
    ['嫉妒', '羨慕'],
    ['運氣', '緣分'],
  ],
  unusual: [
    ['泡泡紙', '保鮮膜'],
    ['痠痛貼布', '暖暖包'],
    ['不求人', '按摩棒'],
    ['捕蚊燈', '電蚊拍'],
    ['扭蛋', '夾娃娃機'],
    ['指尖陀螺', '魔術方塊'],
    ['自拍棒', '三腳架'],
    ['水晶球', '雪花球'],
  ],
};

export function fallbackCandidates(category: ContentCategory): ContentCandidate[] {
  return BANK[category].map(([civilianWord, spyWord]) => ({ category, civilianWord, spyWord }));
}

export function allFallbackCandidates(): ContentCandidate[] {
  return (Object.keys(BANK) as ContentCategory[]).flatMap(fallbackCandidates);
}
