import validateObject from './validate_object';
import ValidationError from '../error/validation_error';
import {getType, isObject, isString} from '../util/get_type';

import type {StyleReference} from '../reference/latest';
import type {StyleSpecification} from '../types';

type ClipLayerTargetValidatorOptions = {
    key: string;
    value: unknown;
    style: Partial<StyleSpecification>;
    styleSpec: StyleReference;
};

// A clip-layer-layers entry is either a layer id or a {featuresetId, importId} featureset reference
export default function validateClipLayerTarget(options: ClipLayerTargetValidatorOptions): ValidationError[] {
    if (isString(options.value)) return [];
    if (!isObject(options.value)) {
        return [new ValidationError(options.key, options.value, `string or object expected, ${getType(options.value)} found`)];
    }

    return validateObject({
        key: options.key,
        value: options.value,
        valueSpec: options.styleSpec.clipLayerTarget as Record<PropertyKey, unknown>,
        style: options.style,
        styleSpec: options.styleSpec
    });
}
