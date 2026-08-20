import { Widget } from "../domain/Widget";

export class WidgetStore {
  private items: Widget[] = [];

  save(widget: Widget): void {
    this.items.push(widget);
  }
}
