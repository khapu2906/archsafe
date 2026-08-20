import { Widget } from "@acme/pkg-b";

export class WidgetLabel {
  constructor(private widget: Widget) {}

  describe(): string {
    return `widget:${this.widget.id}`;
  }
}
