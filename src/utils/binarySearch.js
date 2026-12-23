/*
 * Binary searches in rising columns. A column may hold its values relative to
 * a reference (`refPoint`), which is added before comparing.
 */

/**
 * Index of the first value >= `target`; the length if there is none.
 * @param {ArrayLike<number>} arr
 * @param {number} target
 */
export function findFirstGE(arr, target, ref = 0) {
	let lo = 0;
	let hi = arr.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (arr[mid] + ref >= target) hi = mid;
		else lo = mid + 1;
	}
	return lo;
}

/**
 * Index of the last value <= `target`; -1 if there is none.
 * @param {ArrayLike<number>} arr
 * @param {number} target
 */
export function findLastLE(arr, target, ref = 0) {
	let lo = 0;
	let hi = arr.length;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (arr[mid] + ref <= target) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1;
}

/**
 * Index of the value closest to `target`, the later one if two are; 0 in an
 * empty column.
 * @param {ArrayLike<number>} arr
 * @param {number} target
 */
export function findClosest(arr, target, ref = 0) {
	const next = Math.min(findFirstGE(arr, target, ref), arr.length - 1);
	if (next <= 0) return 0;
	const before = Math.abs(arr[next - 1] + ref - target);
	return before < Math.abs(arr[next] + ref - target) ? next - 1 : next;
}
