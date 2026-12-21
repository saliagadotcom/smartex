import { Schema } from 'effect'

// Synthetic, non-sensitive fixture. Six books keep one run under a second of work.
export const Book = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  author: Schema.String
})
export type Book = typeof Book.Type

export const books: ReadonlyArray<Book> = [
  { id: 'b01', title: 'The Dispossessed', author: 'Ursula K. Le Guin' },
  { id: 'b02', title: 'Piranesi', author: 'Susanna Clarke' },
  { id: 'b03', title: 'The Remains of the Day', author: 'Kazuo Ishiguro' },
  { id: 'b04', title: 'A Canticle for Leibowitz', author: 'Walter M. Miller Jr.' },
  { id: 'b05', title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin' },
  { id: 'b06', title: 'Small Things Like These', author: 'Claire Keegan' }
]

export const planId = 'reading-2026-12'
export const shelfId = 'reading-list'
