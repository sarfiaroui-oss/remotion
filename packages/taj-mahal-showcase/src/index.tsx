import {Composition, registerRoot, staticFile} from 'remotion';
import {TajFilm} from './film';
import {DirectorFilm, directorData, directorId} from './motion-director/film';
import {
	MotionFilm,
	motionData,
	motionId,
	motionOutput,
	type MotionProps,
} from './motion/film';
import type {FilmProps, Production} from './production';
import {films, FPS, variants} from './stories';

let production: Promise<Record<string, Production>> | undefined;
const getProduction = () => {
	production ??= fetch(staticFile('production.json')).then((response) => {
		if (!response.ok) {
			throw new Error(
				'Production data is missing. Run the narration step before starting Studio.',
			);
		}
		return response.json();
	});
	return production;
};

const items = films.flatMap((film, index) => {
	const base = {
		id: film.id,
		film,
		width: index === 5 ? 1080 : 3840,
		height: index === 5 ? 1920 : 2160,
		enhanced: true,
	};
	if (index === 9) {
		return [base, {...base, id: `${film.id}-neutral`, enhanced: false}];
	}
	if (index === 5) {
		return [
			base,
			...variants.map(({suffix, width, height}) => ({
				...base,
				id: `${film.id}-${suffix}`,
				width,
				height,
			})),
		];
	}
	return [base];
});

const Root = () => (
	<>
		<Composition
			id={directorId}
			component={DirectorFilm}
			{...motionOutput}
			defaultProps={
				{production: null, includeAudio: true} satisfies MotionProps
			}
			calculateMetadata={async ({props}) => {
				if (props.production)
					return {durationInFrames: props.production.frames};
				const response = await fetch(staticFile(directorData));
				if (response.status === 404) return {};
				if (!response.ok)
					throw new Error('Could not load director cut production data.');
				const data = ((await response.json()) as Record<string, Production>)[
					motionId
				];
				return {
					durationInFrames: data.frames,
					props: {...props, production: data},
				};
			}}
		/>
		<Composition
			id={motionId}
			component={MotionFilm}
			{...motionOutput}
			defaultProps={
				{production: null, includeAudio: true} satisfies MotionProps
			}
			calculateMetadata={async ({props}) => {
				if (props.production) {
					return {durationInFrames: props.production.frames};
				}
				const response = await fetch(staticFile(motionData));
				if (response.status === 404) {
					return {};
				}
				if (!response.ok) {
					throw new Error('Could not load the motion production data.');
				}
				const films = (await response.json()) as Record<string, Production>;
				const data = films[motionId];
				return {
					durationInFrames: data.frames,
					props: {...props, production: data},
				};
			}}
		/>
		{items.map(({id, film, width, height, enhanced}) => (
			<Composition
				key={id}
				id={id}
				component={TajFilm}
				width={width}
				height={height}
				fps={FPS}
				durationInFrames={film.seconds * FPS}
				defaultProps={
					{filmId: film.id, production: null, enhanced} satisfies FilmProps
				}
				calculateMetadata={async ({props}) => {
					const data =
						props.production ?? (await getProduction())[props.filmId];
					return {
						durationInFrames: data.frames,
						props: {...props, production: data},
					};
				}}
			/>
		))}
	</>
);

registerRoot(Root);
