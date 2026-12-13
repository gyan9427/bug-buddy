// Bug: strings used where numbers are expected.
export const retries: number = 'three';

function double(value: number): number {
  return value * 2;
}

export const result = double('21');
