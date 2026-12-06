/** Doubling typed-array builders used while reading; `finish()` copies to an exact-size array. */

type TypedArrayConstructor<T> = { new (length: number): T };

interface NumericArray {
	length: number;
	[index: number]: number;
	set(array: ArrayLike<number>, offset?: number): void;
	slice(start?: number, end?: number): this;
	subarray(start?: number, end?: number): this;
}

export class Growable<T extends NumericArray> {
	data: T;
	length = 0;
	private readonly ctor: TypedArrayConstructor<T>;

	constructor(ctor: TypedArrayConstructor<T>, initialCapacity = 1024) {
		this.ctor = ctor;
		this.data = new ctor(Math.max(16, initialCapacity));
	}

	/** Ensure room for `extra` more entries and return the write offset. */
	reserve(extra: number): number {
		const needed = this.length + extra;
		if (needed > this.data.length) {
			let capacity = this.data.length * 2;
			while (capacity < needed) capacity *= 2;
			const next = new this.ctor(capacity);
			next.set(this.data.subarray(0, this.length));
			this.data = next;
		}
		return this.length;
	}

	push(value: number): void {
		if (this.length === this.data.length) this.reserve(1);
		this.data[this.length++] = value;
	}

	clear(): void {
		this.length = 0;
	}

	finish(): T {
		return this.data.slice(0, this.length);
	}
}

export const growableF64 = (capacity?: number) => new Growable(Float64Array, capacity);
export const growableF32 = (capacity?: number) => new Growable(Float32Array, capacity);
export const growableU32 = (capacity?: number) => new Growable(Uint32Array, capacity);
export const growableI32 = (capacity?: number) => new Growable(Int32Array, capacity);
export const growableU16 = (capacity?: number) => new Growable(Uint16Array, capacity);
export const growableU8 = (capacity?: number) => new Growable(Uint8Array, capacity);
