export type Category = 'description and abstract concept' | 'entity' | 'human being'
  | 'numeric value' | 'location' | 'abbreviation';

export type CountRule = {
  /** Alternatives under a single count. Each matching instance counts once. */
  categories: Category[];
  comparison: 'at least' | 'exactly';
  count: number;
};

export type DateRule = {
  category: Category;
  direction: 'before' | 'after';
  /** English month, day and four-digit year, as written in the question. */
  date: string;
};

export type Predicate = {
  /** All count requirements for both users in a symmetric query, or for one user. */
  first: CountRule[];
  /** Empty for symmetric queries. Otherwise all requirements for the other user. */
  other: CountRule[];
  /** Universal restrictions applying to both users. Empty if none. */
  dates: DateRule[];
};
