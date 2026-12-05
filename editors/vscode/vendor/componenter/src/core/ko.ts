// Korean names and descriptions, and the categories of components.

export const CATEGORIES_KO = {
	display: '이름·표시', durability: '내구도·개수', combat: '전투', equip: '장비', use: '음식·사용', enchant: '마법·제작', contents: '내용물', block: '블록', entity: '엔티티', misc: '기타',
} as const;
export type Category = keyof typeof CATEGORIES_KO;
interface Info { name: string; desc: string; cat: Category }

const T: Record<string, [Category, string, string]> = {
	custom_name: ['display', '사용자 지정 이름', '모루로 지은 것과 같은 이름입니다. 기울임체로 표시되고 모루에서 바꿀 수 있습니다.'],
	item_name: ['display', '아이템 이름', '아이템의 기본 이름을 바꿉니다. 모루에서 지울 수 없고 기울임체가 아닙니다.'],
	lore: ['display', '설명(로어)', '툴팁에 표시되는 설명 줄 목록입니다.'],
	rarity: ['display', '희귀도', '이름의 기본 색을 정합니다.'],
	item_model: ['display', '아이템 모델', '표시할 아이템 모델 정의의 ID입니다.'],
	custom_model_data: ['display', '사용자 지정 모델 데이터', '리소스 팩의 아이템 모델에서 사용할 값입니다.'],
	tooltip_display: ['display', '툴팁 표시', '툴팁 전체 또는 특정 컴포넌트의 설명을 숨깁니다.'],
	tooltip_style: ['display', '툴팁 스타일', '툴팁 배경과 테두리 텍스처를 바꿉니다.'],
	hide_tooltip: ['display', '툴팁 숨기기', '툴팁을 완전히 숨깁니다.'],
	hide_additional_tooltip: ['display', '추가 툴팁 숨기기', '아이템별 추가 설명을 숨깁니다.'],
	enchantment_glint_override: ['display', '마법 광택', '마법 부여 광택을 강제로 켜거나 끕니다.'],
	dyed_color: ['display', '염색 색상', '가죽 갑옷 등 염색 가능한 아이템의 색입니다.'],
	map_color: ['display', '지도 색상', '지도 아이템 무늬의 색입니다.'],

	max_stack_size: ['durability', '최대 개수', '한 칸에 겹칠 수 있는 최대 개수입니다. 내구도와 함께 쓰려면 1이어야 합니다.'],
	max_damage: ['durability', '최대 내구도', '아이템의 내구도입니다. damage가 함께 필요하고 max_stack_size는 1이어야 합니다.'],
	damage: ['durability', '소모된 내구도', '지금까지 닳은 내구도입니다.'],
	unbreakable: ['durability', '파괴 불가', '내구도가 닳지 않습니다.'],
	repairable: ['durability', '수리 재료', '모루에서 수리할 때 쓸 수 있는 재료입니다.'],
	repair_cost: ['durability', '모루 비용', '모루 작업에 추가로 드는 경험치 레벨입니다.'],
	break_sound: ['durability', '파괴 소리', '내구도가 다해 부서질 때 나는 소리입니다.'],

	attribute_modifiers: ['combat', '속성 수정자', '공격력, 방어력, 이동 속도 등을 바꿉니다. 아이템의 기본 속성을 대체합니다.'],
	weapon: ['combat', '무기', '공격할 때 닳는 내구도와 방패 무력화 시간을 정합니다.'],
	attack_range: ['combat', '공격 사거리', '공격이 닿는 최소·최대 거리입니다.'],
	minimum_attack_charge: ['combat', '최소 공격 충전', '공격에 필요한 공격 게이지의 최소 비율입니다.'],
	damage_type: ['combat', '피해 유형', '이 아이템으로 공격할 때의 피해 유형입니다.'],
	blocks_attacks: ['combat', '공격 방어', '방패처럼 우클릭으로 공격을 막을 수 있게 합니다.'],
	kinetic_weapon: ['combat', '돌진 무기', '창처럼 움직이는 속도에 따라 피해를 줍니다.'],
	piercing_weapon: ['combat', '관통 무기', '여러 대상을 꿰뚫는 찌르기 공격을 합니다.'],
	swing_animation: ['combat', '휘두르기 동작', '공격하거나 상호작용할 때의 동작입니다.'],
	attack_animation: ['combat', '공격 동작', '공격할 때의 동작입니다.'],
	interact_animation: ['combat', '상호작용 동작', '상호작용할 때의 동작입니다.'],
	intangible_projectile: ['combat', '회수 불가 투사체', '발사된 투사체를 크리에이티브가 아니면 주울 수 없습니다.'],
	charged_projectiles: ['combat', '장전된 투사체', '쇠뇌에 장전된 투사체입니다.'],
	death_protection: ['combat', '죽음 방지', '불사의 토템처럼 죽음을 막습니다.'],
	damage_resistant: ['combat', '피해 저항', '아이템이 특정 피해에 파괴되지 않습니다.'],
	fire_resistant: ['combat', '화염 저항', '불과 용암에 타지 않습니다.'],

	equippable: ['equip', '장착 가능', '지정한 슬롯에 장착할 수 있게 합니다. slot이 필수입니다.'],
	glider: ['equip', '활공', '장착하면 겉날개처럼 활공합니다. equippable이 필요합니다.'],
	trim: ['equip', '갑옷 장식', '갑옷의 장식 재료와 무늬입니다.'],
	mob_visibility: ['equip', '몹 시야', '특정 몹이 착용자를 알아채는 거리를 바꿉니다.'],

	food: ['use', '음식', '먹었을 때 회복하는 배고픔과 포만감입니다. 1.21.2부터 consumable이 필요합니다.'],
	consumable: ['use', '소모 가능', '우클릭으로 먹거나 마실 수 있게 합니다.'],
	use_cooldown: ['use', '재사용 대기시간', '사용 후 다시 쓸 수 있을 때까지의 시간입니다.'],
	use_remainder: ['use', '사용 후 잔여물', '사용한 뒤 남는 아이템입니다.'],
	use_effects: ['use', '사용 중 효과', '사용하는 동안의 이동 속도와 달리기 가능 여부입니다.'],
	potion_contents: ['use', '포션 내용물', '포션 종류, 색, 효과입니다.'],
	potion_duration_scale: ['use', '포션 지속시간 배율', '포션 효과 지속 시간의 배율입니다.'],
	suspicious_stew_effects: ['use', '수상한 스튜 효과', '수상한 스튜를 먹었을 때의 효과입니다.'],
	ominous_bottle_amplifier: ['use', '불길한 병 단계', '흉조 효과의 단계입니다.'],
	tool: ['use', '도구', '블록별 채굴 속도와 드롭 여부를 정합니다.'],
	instrument: ['use', '염소 뿔 소리', '염소 뿔을 불 때 나는 소리입니다.'],
	jukebox_playable: ['use', '주크박스 재생', '주크박스에 넣어 재생할 수 있게 합니다.'],
	lodestone_tracker: ['use', '자석석 추적', '나침반이 가리킬 위치입니다.'],
	cooking_fuel: ['use', '화로 연료', '화로 연료로 쓸 때의 연소 시간입니다.'],
	brewing_fuel: ['use', '양조 연료', '양조기 연료로 쓸 때의 횟수입니다.'],
	compostable: ['use', '퇴비화', '퇴비통에 넣을 수 있게 합니다.'],
	villager_food: ['use', '주민 음식', '주민이 먹었을 때의 영양입니다.'],
	dispense_behavior: ['use', '발사기 동작', '발사기에서 발사될 때의 동작입니다.'],
	block_transformer: ['use', '블록 변환', '블록에 사용해 다른 블록으로 바꿉니다.'],

	enchantments: ['enchant', '마법 부여', '아이템에 부여된 마법과 레벨입니다.'],
	stored_enchantments: ['enchant', '저장된 마법', '마법이 부여된 책에 담긴 마법입니다.'],
	enchantable: ['enchant', '마법 부여 가능', '마법 부여대에서의 마법 부여 적성입니다.'],
	provides_trim_material: ['enchant', '장식 재료 제공', '갑옷 장식의 재료로 쓸 수 있게 합니다.'],
	provides_banner_patterns: ['enchant', '현수막 무늬 제공', '베틀의 무늬 칸에 쓸 수 있게 합니다.'],
	provides_pottery_pattern: ['enchant', '도자기 무늬 제공', '장식된 도자기의 무늬로 쓸 수 있게 합니다.'],
	dye: ['enchant', '염료', '염료로 쓸 때의 색입니다.'],
	recipes: ['enchant', '조합법', '지식의 책이 잠금 해제하는 조합법입니다.'],

	container: ['contents', '보관함 내용물', '상자, 셜커 상자 등에 든 아이템입니다.'],
	container_loot: ['contents', '보관함 루트 테이블', '처음 열 때 채워질 루트 테이블입니다.'],
	bundle_contents: ['contents', '꾸러미 내용물', '꾸러미에 든 아이템입니다.'],
	lock: ['contents', '잠금', '조건에 맞는 아이템을 들어야 열 수 있습니다.'],
	written_book_content: ['contents', '완성된 책 내용', '제목, 작가, 쪽입니다. title과 author가 필수입니다.'],
	writable_book_content: ['contents', '책과 깃펜 내용', '책과 깃펜의 쪽입니다.'],
	fireworks: ['contents', '폭죽 로켓', '폭죽 로켓의 비행 시간과 폭발입니다.'],
	firework_explosion: ['contents', '폭죽 폭발', '폭죽 탄약의 폭발 모양과 색입니다.'],
	map_id: ['contents', '지도 번호', '표시할 지도의 번호입니다.'],
	map_decorations: ['contents', '지도 표시', '지도에 표시할 아이콘입니다.'],
	profile: ['contents', '플레이어 프로필', '플레이어 머리의 스킨입니다.'],
	custom_data: ['misc', '사용자 지정 데이터', '게임이 쓰지 않는 자유로운 데이터입니다. 아이템 구분에 유용합니다.'],

	can_break: ['block', '파괴 가능 블록', '모험 모드에서 부술 수 있는 블록입니다.'],
	can_place_on: ['block', '설치 가능 블록', '모험 모드에서 설치할 수 있는 바탕 블록입니다.'],
	block_state: ['block', '블록 상태', '설치되는 블록의 상태입니다.'],
	block_entity_data: ['block', '블록 엔티티 데이터', '설치되는 블록의 NBT입니다.'],
	banner_patterns: ['block', '현수막 무늬', '현수막이나 방패의 무늬입니다.'],
	base_color: ['block', '방패 바탕색', '방패의 바탕색입니다.'],
	bees: ['block', '벌', '벌통에 든 벌입니다.'],
	pot_decorations: ['block', '도자기 장식', '장식된 도자기 네 면의 무늬입니다.'],
	note_block_sound: ['block', '소리 블록 소리', '이 머리를 소리 블록에 올렸을 때의 소리입니다.'],
	debug_stick_state: ['block', '디버그 막대 상태', '디버그 막대가 블록별로 고른 속성입니다.'],
	sign_text_front: ['block', '표지판 앞면', '표지판 앞면의 글입니다. 네 줄이 필요합니다.'],
	sign_text_back: ['block', '표지판 뒷면', '표지판 뒷면의 글입니다. 네 줄이 필요합니다.'],
	waxed: ['block', '밀랍칠', '밀랍칠 된 상태로 설치됩니다.'],

	entity_data: ['entity', '엔티티 데이터', '소환되는 엔티티의 NBT입니다. id가 필수입니다.'],
	bucket_entity_data: ['entity', '양동이 엔티티 데이터', '양동이에 든 엔티티의 NBT입니다.'],
	sulfur_cube_content: ['entity', '유황 큐브 내용물', '유황 큐브가 담고 있는 아이템입니다.'],
};

const MOBS: Record<string, string> = {
	axolotl: '아홀로틀', cat: '고양이', chicken: '닭', cow: '소', cushion: '방석', fox: '여우', frog: '개구리', horse: '말', llama: '라마', mooshroom: '무시룸', painting: '그림', parrot: '앵무새', pig: '돼지',
	rabbit: '토끼', salmon: '연어', sheep: '양', shulker: '셜커', tropical_fish: '열대어', villager: '주민', wolf: '늑대', zombie_nautilus: '좀비 노틸러스',
};
const PARTS: Record<string, string> = { variant: '변종', sound_variant: '소리 변종', collar: '목줄 색', color: '색', size: '크기', base_color: '바탕색', pattern: '무늬', pattern_color: '무늬 색' };

export function infoKo(id: string): Info | undefined {
	const t = T[id];
	if (t) return { cat: t[0], name: t[1], desc: t[2] };
	const [mob, part] = id.split('/');
	if (part) return { cat: 'entity', name: `${MOBS[mob] ?? mob} ${PARTS[part] ?? part}`, desc: `소환되거나 설치되는 ${MOBS[mob] ?? mob}의 ${PARTS[part] ?? part}입니다.` };
	return undefined;
}
