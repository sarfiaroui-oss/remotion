export type Scene = readonly [
	chapter: string,
	headline: string,
	narration: string,
];
export type Film = {
	id: string;
	title: string;
	voice: 'am_michael' | 'af_heart' | 'bm_george';
	seconds: number;
	scenes: readonly Scene[];
};

export const films: Film[] = [
	{
		id: '01-eternal-love-story',
		title: 'An Eternal Love Story',
		voice: 'bm_george',
		seconds: 90,
		scenes: [
			[
				'01 / Dawn',
				'A love remembered',
				'Some monuments are built to celebrate power. Others are built to preserve a memory. The Taj Mahal was built to remember a love.',
			],
			[
				'02 / The empire',
				'A Mughal court',
				'In the seventeenth century, the Mughal court brought artists, builders and craftspeople together. Shah Jahan ruled an empire whose architecture could express devotion as powerfully as it expressed authority.',
			],
			[
				'03 / Loss',
				'Mumtaz Mahal',
				'When Mumtaz Mahal died in sixteen thirty-one, Shah Jahan commissioned a mausoleum in her memory. Its setting on the Yamuna River gave the project an extraordinary space for reflection.',
			],
			[
				'04 / Construction',
				'Years in the making',
				'Construction began in sixteen thirty-two. Many skilled hands worked across the complex. The work moved from foundations and masonry to carved surfaces, calligraphy and delicate inlay.',
			],
			[
				'05 / The stone',
				'Flowers in marble',
				'Look past the silhouette and the building changes scale. Flowers set into polished marble bring color to the walls. The smallest detail can hold the eye as firmly as the dome.',
			],
			[
				'06 / Dusk',
				'What endures',
				'At dusk the river grows dark and the marble holds the last of the light. The Taj still carries the name of the woman it was made to remember.',
			],
		],
	},
	{
		id: '02-architectural-genius',
		title: 'The Architectural Genius',
		voice: 'am_michael',
		seconds: 60,
		scenes: [
			[
				'01 / Plan',
				'Begin with the axis',
				'Start with a single line. At the Taj Mahal, the entrance, garden path, reflecting water and central mausoleum align along a powerful visual axis.',
			],
			[
				'02 / Elevation',
				'The centered dome',
				'The great bulbous dome rises over the central chamber. Smaller domed pavilions echo its outline, repeating the shape at a different scale.',
			],
			[
				'03 / Corners',
				'Four minarets',
				'Four slender minarets mark the corners of the platform. Their repeated profiles establish the outer edges of the composition.',
			],
			[
				'04 / Detail',
				'A geometry of flowers',
				'Carved borders, geometric patterns and floral stone inlay interact. Far away, the marble reads as one surface. Close up, it becomes a field of small, precise shapes.',
			],
			[
				'05 / Garden',
				'The river at the far end',
				'The formal garden is divided into quarters. The mausoleum stands at the river end of the garden, where the axial view terminates in white marble.',
			],
		],
	},
	{
		id: '03-exploring-the-beauty',
		title: 'Exploring the Beauty',
		voice: 'af_heart',
		seconds: 60,
		scenes: [
			[
				'01 / Threshold',
				'Through the gate',
				'Enter through the great gateway. The opening frames the mausoleum in the distance, so the first view feels like a picture you can walk into.',
			],
			[
				'02 / Gardens',
				'Follow the water',
				'A long water channel leads the eye through the garden. In still conditions the stone and sky appear again below the horizon.',
			],
			[
				'03 / Facade',
				'The central arch',
				'As the facade draws closer, the central arch fills the view. The repeated smaller arches give the surface a rhythm that is easy to miss at a distance.',
			],
			[
				'04 / Silhouette',
				'From base to finial',
				'Follow a minaret upward. Its vertical profile sets off the curve of the dome. The building changes shape every time your eye shifts to a different part.',
			],
			[
				'05 / Ornament',
				'See the small things',
				'Pause at the stonework. The marble is a field of shadows and fine details. A closer look reveals a second Taj inside the famous silhouette.',
			],
		],
	},
	{
		id: '04-through-the-centuries',
		title: 'Through the Centuries',
		voice: 'bm_george',
		seconds: 90,
		scenes: [
			[
				'01 / Seventeenth century',
				'Mughal Agra',
				'The story begins in seventeenth century Agra. The Yamuna shaped the riverfront, and the imperial court commissioned gardens and buildings that addressed the water.',
			],
			[
				'02 / 1631',
				'A commission born of loss',
				'Mumtaz Mahal died in sixteen thirty-one. Shah Jahan commissioned a mausoleum in her memory, bringing the Mughal tradition of monumental tomb gardens to an immense new scale.',
			],
			[
				'03 / 1632',
				'Work begins',
				'Work began in sixteen thirty-two. Stone, labor and expertise had to arrive in the right order. The project grew into an entire ensemble of buildings, gardens and waterworks.',
			],
			[
				'04 / 1653',
				'A completed ensemble',
				'Work on the main mausoleum and the wider complex took place in stages. By the middle of the century, the ensemble brought together marble, sandstone, structured gardens and the river.',
			],
			[
				'05 / 1983',
				'World Heritage',
				'In nineteen eighty-three, UNESCO inscribed the Taj Mahal on the World Heritage List. It recognized the ensemble as an outstanding work of Mughal architecture.',
			],
			[
				'06 / Today',
				'Preserving a living place',
				'Conservation continues across the complex. The challenge is to preserve the materials and the garden setting while welcoming the people who come to see them.',
			],
		],
	},
	{
		id: '05-cinematic-masterpiece',
		title: 'A Cinematic Masterpiece',
		voice: 'af_heart',
		seconds: 60,
		scenes: [
			[
				'01 / Atmosphere',
				'Light on the river',
				'At first, only a line of light separates water from sky. In this artistic reconstruction, the Taj Mahal emerges in layers through the morning air.',
			],
			[
				'02 / Marble',
				'A luminous surface',
				'White marble looks different as the angle of the light changes. Here, warm highlights and cool shadows make the silhouette feel almost sculpted from the sky.',
			],
			[
				'03 / Reflection',
				'A second horizon',
				'Below the terrace, the reflected image has a softer edge. Even a small ripple breaks the perfect outline and brings the water into view.',
			],
			[
				'04 / Distance',
				'Foreground and sky',
				'Near objects move quickly across the frame while distant forms barely shift. That difference lets us feel the space between the garden and the river.',
			],
			[
				'05 / Afterglow',
				'The light falls away',
				'The last color settles behind the dome. Its outline is enough. An architecture of light becomes, for a moment, an architecture of shadow.',
			],
		],
	},
	{
		id: '06-taj-mahal-in-60-seconds',
		title: 'Taj Mahal in 60 Seconds',
		voice: 'am_michael',
		seconds: 60,
		scenes: [
			[
				'01 / The hook',
				'What makes it timeless?',
				'How did a monument built centuries ago become one of the most recognizable buildings on Earth?',
			],
			[
				'02 / Who',
				'Shah Jahan',
				'The Mughal emperor Shah Jahan commissioned the Taj Mahal in Agra after the death of his wife, Mumtaz Mahal.',
			],
			[
				'03 / Where',
				'On the Yamuna',
				'The mausoleum sits at the river end of a formal garden. A long central path frames the white marble as you approach.',
			],
			[
				'04 / Shape',
				'A dome, four towers',
				'One dome dominates the silhouette. Four minarets anchor the corners. The same shapes stay legible even when you see the building from far away.',
			],
			[
				'05 / Detail',
				'Flowers made of stone',
				'Get closer and the outline gives way to calligraphy, carved marble and tiny colored stones set into floral patterns.',
			],
			[
				'06 / Legacy',
				'A world landmark',
				'The Taj Mahal joined the World Heritage List in nineteen eighty-three. Hundreds of years after it was built, its setting and proportions still command attention.',
			],
		],
	},
	{
		id: '07-ten-fascinating-facts',
		title: 'Ten Fascinating Facts',
		voice: 'af_heart',
		seconds: 90,
		scenes: [
			[
				'01 / Location',
				'Agra, India',
				'The Taj Mahal stands in Agra, in the Indian state of Uttar Pradesh, on the bank of the Yamuna River.',
			],
			[
				'02 / Patron',
				'Shah Jahan',
				'The Mughal emperor Shah Jahan commissioned the complex. It became one of the best known works of architecture from his reign.',
			],
			[
				'03 / Dedication',
				'Mumtaz Mahal',
				'It was built in memory of Mumtaz Mahal, who died in sixteen thirty-one. Her name is inseparable from the place today.',
			],
			[
				'04 / Construction',
				'Work began in 1632',
				'Construction began in sixteen thirty-two and proceeded in stages. The mausoleum belongs to a much larger architectural and garden ensemble.',
			],
			[
				'05 / Marble',
				'A white marble mausoleum',
				'White marble gives the central building its distinctive appearance. Other parts of the complex make extensive use of red sandstone.',
			],
			[
				'06 / Symmetry',
				'A central axis',
				'A strong central axis organizes the entrance and garden. The mausoleum itself is framed by paired forms that balance the view.',
			],
			[
				'07 / Inlay',
				'Decorative stonework',
				'Craftspeople laid colored stones into marble to create flowers and other motifs. These delicate details are visible only at a much closer scale.',
			],
			[
				'08 / Landscape',
				'A four-part garden',
				'The formal garden is divided into quarters. Its paths and water features direct the eye toward the mausoleum.',
			],
			[
				'09 / Inscriptions',
				'Calligraphy at monumental scale',
				'Calligraphic inscriptions mark important entrances and surfaces. Lettering is an integral part of the architecture and its ornament.',
			],
			[
				'10 / Recognition',
				'World Heritage since 1983',
				'UNESCO inscribed the Taj Mahal on the World Heritage List in nineteen eighty-three, recognizing its significance as an architectural ensemble.',
			],
		],
	},
	{
		id: '08-sounds-and-soul',
		title: 'The Sounds and Soul',
		voice: 'bm_george',
		seconds: 60,
		scenes: [
			[
				'01 / Air',
				'Listen to the space',
				'A place can be vivid in sound long before we see it. Imagine air moving through the garden as the river comes into view.',
			],
			[
				'02 / Water',
				'A quiet line',
				'A pool has its own rhythm. In this original soundscape, low notes and small ripples leave space for the voice to remain clear.',
			],
			[
				'03 / Stone',
				'An imagined echo',
				'A footstep finds an edge, then fades. These sounds are a studio interpretation of the space, built from original tones and textures.',
			],
			[
				'04 / Pulse',
				'See the rhythm',
				'Watch the line move as the sound changes. Broad movement follows the lower tones. Fine motion appears as the upper frequencies become louder.',
			],
			[
				'05 / Silence',
				'Leave room for quiet',
				'A pause can change what we hear next. As the music falls away, the suggestion of wind and water is all that remains.',
			],
		],
	},
	{
		id: '09-ultra-hd-documentary',
		title: 'An Ultra HD Documentary',
		voice: 'bm_george',
		seconds: 120,
		scenes: [
			[
				'01 / River',
				'Where the Yamuna bends',
				'The Taj Mahal takes its place at the end of a garden and beside a river. To understand its architecture, begin with the space around it: water, sky and a long approach.',
			],
			[
				'02 / Court',
				'A seventeenth century commission',
				'Shah Jahan ruled the Mughal Empire when Mumtaz Mahal died in sixteen thirty-one. He commissioned a mausoleum in her memory. Work began the following year and continued in stages.',
			],
			[
				'03 / Approach',
				'An architecture of alignment',
				'From the entrance, the paths and water establish a central line. The eye follows it from the foreground to the mausoleum. The complex makes distance itself part of the experience.',
			],
			[
				'04 / Form',
				'Marble above the terrace',
				'The main dome stands above a series of smaller forms. Four minarets outline the platform. The complex keeps a distinct silhouette while filling every level with changes in scale.',
			],
			[
				'05 / Craft',
				'Designed for a second look',
				'A decorative band or a single flower can reward the same attention as the entire building. Calligraphy, relief carving and colored stone inlay carry the design down to the scale of a hand.',
			],
			[
				'06 / Landscape',
				'Water, garden and sky',
				'The formal garden divides the space into quarters. Paths and channels organize the ground. The river opens the north side to a horizon that lies outside the walls.',
			],
			[
				'07 / Legacy',
				'The work of preservation',
				'World Heritage recognition came in nineteen eighty-three. The ongoing work of preservation attends to stone, garden and landscape together. Each part helps the rest of the design make sense.',
			],
			[
				'08 / Closing',
				'A meeting of scales',
				'From the far gate, it is a silhouette. At arm’s length, it is a pattern in stone. The Taj Mahal remains recognizable at both scales, and invites us to stop between them.',
			],
		],
	},
	{
		id: '10-sunrise-to-sunset',
		title: 'From Sunrise to Sunset',
		voice: 'af_heart',
		seconds: 60,
		scenes: [
			[
				'01 / Blue hour',
				'Before the sun',
				'Before dawn, blue settles on the water. In this artistic visualization, the dome is a soft shape against the first bright edge of sky.',
			],
			[
				'02 / Sunrise',
				'The first line of gold',
				'Light reaches the highest stone first. The edge of the dome and the terraces take on a warm band of color.',
			],
			[
				'03 / Morning',
				'A bright reflection',
				'The marble lifts out of shadow. The garden below remains cool, and the pool brings the bright outline down to a second horizon.',
			],
			[
				'04 / Midday',
				'Ivory and blue',
				'At midday, short shadows emphasize each arch and recess. The great white mass of the monument stands against a clear blue sky.',
			],
			[
				'05 / Sunset',
				'The long shadows',
				'As the sun drops, the shadows lengthen across the garden. Gold returns, with a warmer edge than the light that began the day.',
			],
			[
				'06 / Twilight',
				'Back to the river',
				'At twilight, the outline becomes simple again. The final light dissolves into the river, and the long approach falls quiet.',
			],
		],
	},
];

export const FPS = 30;
export const variants = [
	{suffix: 'landscape', width: 3840, height: 2160},
	{suffix: 'square', width: 1080, height: 1080},
	{suffix: 'portrait-4x5', width: 1080, height: 1350},
] as const;
