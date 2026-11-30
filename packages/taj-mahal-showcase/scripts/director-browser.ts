import {DirectorFilm, directorId} from '../src/motion-director/film';
import {renderClip} from './motion-browser';

export const renderMotion = (range: [number, number] | null) =>
	renderClip(range, directorId, DirectorFilm, 13_500_000);
