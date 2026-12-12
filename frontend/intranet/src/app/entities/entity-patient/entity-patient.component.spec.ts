import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EntityPatientComponent } from './entity-patient.component';

describe('EntityPatientComponent', () => {
  let component: EntityPatientComponent;
  let fixture: ComponentFixture<EntityPatientComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EntityPatientComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(EntityPatientComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
