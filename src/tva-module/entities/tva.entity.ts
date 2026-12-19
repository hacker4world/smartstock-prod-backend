import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('tva')
export class Tva {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: (value: string | number) => Number(value),
    },
  })
  amount: number;
}
