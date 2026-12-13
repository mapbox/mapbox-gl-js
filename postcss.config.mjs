import cssnano from 'cssnano';
import inlineSvg from 'postcss-inline-svg';

export default {
    plugins: [
        inlineSvg,
        cssnano(),
    ]
};
