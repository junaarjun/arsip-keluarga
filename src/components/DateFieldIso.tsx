// SATU wrapper form-tanggal internal (keputusan-heroui.md R-4).
// Membungkus DatePicker/DateField/Calendar HeroUI; konversi
// ISO <-> CalendarDate HANYA lewat helper Gilbert dari seam data.
// Komponen lain TIDAK mengimpor tipe @internationalized/date langsung —
// tipe nilai di sini diturunkan dari signature helper itu sendiri.
import { I18nProvider } from "react-aria-components";
import { Calendar } from "@heroui/react/calendar";
import { DateField } from "@heroui/react/date-field";
import { DatePicker } from "@heroui/react/date-picker";
import { Label } from "@heroui/react/label";
import { calendarDateToIso, isoToCalendarDate } from "../data";

type CalendarDateValue = NonNullable<ReturnType<typeof isoToCalendarDate>>;

export function DateFieldIso({
  label,
  valueIso,
  onChange,
}: {
  label: string;
  valueIso: string;
  onChange: (iso: string) => void;
}) {
  return (
    <I18nProvider locale="id-ID">
      <DatePicker
        value={isoToCalendarDate(valueIso || null)}
        onChange={(v) =>
          onChange(
            v ? (calendarDateToIso(v as CalendarDateValue) ?? "") : "",
          )
        }
        granularity="day"
        aria-label={label}
      >
        <Label>{label}</Label>
        <DateField.Group fullWidth>
          <DateField.Input>
            {(segment) => <DateField.Segment segment={segment} />}
          </DateField.Input>
          <DateField.Suffix>
            <DatePicker.Trigger>
              <DatePicker.TriggerIndicator />
            </DatePicker.Trigger>
          </DateField.Suffix>
        </DateField.Group>
        <DatePicker.Popover>
          <Calendar aria-label={label}>
            <Calendar.Header>
              <Calendar.YearPickerTrigger>
                <Calendar.YearPickerTriggerHeading />
                <Calendar.YearPickerTriggerIndicator />
              </Calendar.YearPickerTrigger>
              <Calendar.NavButton slot="previous" />
              <Calendar.NavButton slot="next" />
            </Calendar.Header>
            <Calendar.Grid>
              <Calendar.GridHeader>
                {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
              </Calendar.GridHeader>
              <Calendar.GridBody>
                {(date) => <Calendar.Cell date={date} />}
              </Calendar.GridBody>
            </Calendar.Grid>
            <Calendar.YearPickerGrid>
              <Calendar.YearPickerGridBody>
                {({ year }) => <Calendar.YearPickerCell year={year} />}
              </Calendar.YearPickerGridBody>
            </Calendar.YearPickerGrid>
          </Calendar>
        </DatePicker.Popover>
      </DatePicker>
    </I18nProvider>
  );
}
