import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EntityVcardComponent } from './entity-vcard.component';

describe('EntityVcardComponent', () => {
  let component: EntityVcardComponent;
  let fixture: ComponentFixture<EntityVcardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EntityVcardComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(EntityVcardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
