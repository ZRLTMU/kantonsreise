import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'journey-confirmation-dialog',
  templateUrl: './journey-confirmation-dialog.component.html',
})
export class JourneyConfirmationDialogComponent {
  @Input() title = '';
  @Input() message = '';
  @Input() confirmLabel = 'Confirm';

  @Output() confirmed = new EventEmitter<void>();

  public confirm() {
    this.confirmed.emit();
  }
}
