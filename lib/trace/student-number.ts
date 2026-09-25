/** School student number: grade (1 digit), class (2 digits), student (2 digits). */
export function parseStudentNumber(value: string): {
  grade: number;
  classNumber: number;
  className: string;
  numberInClass: number;
} | null {
  if (!/^[1-3]\d{4}$/.test(value)) return null;
  const grade = Number(value[0]);
  const classNumber = Number(value.slice(1, 3));
  const numberInClass = Number(value.slice(3, 5));
  if (classNumber === 0 || numberInClass === 0) return null;
  return { grade, classNumber, className: `${classNumber}반`, numberInClass };
}
